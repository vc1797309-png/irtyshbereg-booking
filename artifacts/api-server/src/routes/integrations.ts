import { timingSafeEqual } from "node:crypto";
import { Router, type IRouter } from "express";
import {
  LookupCompanyByInnBody,
  LookupCompanyByInnResponse,
  SuggestOmskAddressesBody,
  SuggestOmskAddressesResponse,
} from "@workspace/api-zod";
import { handleTelegramCallback } from "../lib/telegram";

const router: IRouter = Router();

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

router.post("/dadata/party", async (req, res): Promise<void> => {
  const parsed = LookupCompanyByInnBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Введите ИНН из 10 или 12 цифр." });
    return;
  }

  const inn = parsed.data.inn;
  const apiKey = process.env.DADATA_API_KEY;
  if (!apiKey) {
    res.json(LookupCompanyByInnResponse.parse({
      inn,
      name: "ООО «СибПромСтрой-55»",
      kpp: "550101001",
      ogrn: "1155543000000",
      address: "644024, Омская обл., г. Омск, ул. Ленина, д. 10",
      demo: true,
    }));
    return;
  }

  try {
    const response = await fetch(
      "https://suggestions.dadata.ru/suggestions/api/4_1/rs/findById/party",
      {
        method: "POST",
        headers: {
          Authorization: `Token ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ query: inn, count: 1 }),
        signal: AbortSignal.timeout(7000),
      },
    );
    if (!response.ok) {
      req.log.warn({ statusCode: response.status }, "DaData party lookup returned an error");
      res.status(502).json({ error: "Сервис DaData временно недоступен. Повторите поиск." });
      return;
    }

    const payload = await response.json() as {
      suggestions?: Array<{
        value?: string;
        data?: {
          inn?: string;
          kpp?: string | null;
          ogrn?: string;
          ogrnip?: string;
          name?: { full_with_opf?: string; short_with_opf?: string };
          address?: { value?: string; unrestricted_value?: string } | null;
        };
      }>;
    };
    const suggestion = payload.suggestions?.[0];
    const data = suggestion?.data;
    const result = {
      inn: data?.inn ?? inn,
      name: data?.name?.full_with_opf ?? data?.name?.short_with_opf ?? suggestion?.value ?? "",
      kpp: data?.kpp ?? null,
      ogrn: data?.ogrn ?? data?.ogrnip ?? "",
      address: data?.address?.unrestricted_value ?? data?.address?.value ?? "",
      demo: false,
    };
    if (!suggestion || !result.name || !result.ogrn || !result.address) {
      res.status(404).json({ error: "Организация или ИП с таким ИНН не найдены." });
      return;
    }
    res.json(LookupCompanyByInnResponse.parse(result));
  } catch (error) {
    req.log.error({ err: error }, "DaData party lookup failed");
    res.status(502).json({ error: "Не удалось выполнить поиск по ИНН. Повторите попытку." });
  }
});

const demoOmskAddresses = [
  "ул. Ленина, 12, Омск",
  "пр. Карла Маркса, 24, Омск",
  "пр. Мира, 39, Омск",
  "ул. 70 лет Октября, 14, Омск",
  "ул. Красный Путь, 20, Омск",
];

router.post("/dadata/address", async (req, res): Promise<void> => {
  const parsed = SuggestOmskAddressesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Введите не менее трёх символов адреса." });
    return;
  }

  const query = parsed.data.query.trim();
  if (query.length < 3) {
    res.status(400).json({ error: "Введите не менее трёх символов адреса." });
    return;
  }
  const apiKey = process.env.DADATA_API_KEY?.trim();
  if (!apiKey) {
    const normalizedQuery = query.toLocaleLowerCase("ru-RU");
    const matches = demoOmskAddresses.filter((address) =>
      address.toLocaleLowerCase("ru-RU").includes(normalizedQuery),
    );
    const suggestions = [
      ...matches,
      ...demoOmskAddresses.filter((address) => !matches.includes(address)),
    ].slice(0, 5);
    res.json(
      SuggestOmskAddressesResponse.parse({
        suggestions: suggestions.map((value) => ({ value })),
        demo: true,
      }),
    );
    return;
  }

  try {
    const response = await fetch(
      "https://suggestions.dadata.ru/suggestions/api/4_1/rs/suggest/address",
      {
        method: "POST",
        headers: {
          Authorization: `Token ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          query,
          count: 5,
          locations: [{ region: "Омская", city: "Омск" }],
          restrict_value: true,
        }),
        signal: AbortSignal.timeout(7000),
      },
    );

    if (!response.ok) {
      req.log.warn({ statusCode: response.status }, "DaData address lookup returned an error");
      res.status(502).json({ error: "Подсказки адресов временно недоступны." });
      return;
    }

    const payload = (await response.json()) as {
      suggestions?: Array<{ value?: string; data?: { city?: string | null } }>;
    };
    const suggestions = (payload.suggestions ?? [])
      .filter(
        (suggestion) =>
          suggestion.data?.city?.toLocaleLowerCase("ru-RU") === "омск" &&
          typeof suggestion.value === "string" &&
          suggestion.value.length > 0,
      )
      .map((suggestion) => ({ value: suggestion.value! }));

    res.json(SuggestOmskAddressesResponse.parse({ suggestions, demo: false }));
  } catch {
    req.log.error("DaData address lookup failed");
    res.status(502).json({ error: "Не удалось получить подсказки адресов." });
  }
});

router.post("/telegram/webhook", async (req, res): Promise<void> => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_ADMIN_CHAT_ID;
  if (!token || !chatId) {
    res.json({ ok: true, ignored: "telegram_not_configured" });
    return;
  }

  const configuredSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!configuredSecret) {
    res.json({ ok: true, ignored: "telegram_webhook_secret_not_configured" });
    return;
  }
  const suppliedSecret = req.header("x-telegram-bot-api-secret-token") ?? "";
  if (!safeEqual(suppliedSecret, configuredSecret)) {
    res.status(401).json({ error: "Invalid Telegram webhook secret." });
    return;
  }

  const update = req.body as { callback_query?: Parameters<typeof handleTelegramCallback>[0] };
  try {
    await handleTelegramCallback(update?.callback_query, req.log, true);
    res.json({ ok: true });
  } catch (error) {
    req.log.error({ err: error }, "Telegram webhook callback processing failed");
    res.json({ ok: true });
  }
});

export default router;
