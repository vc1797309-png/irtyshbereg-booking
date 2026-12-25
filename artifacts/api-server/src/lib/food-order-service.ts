import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  databaseConfigured,
  db,
  foodCustomersTable,
  foodOrdersTable,
  foodProductsTable,
  foodZonesTable,
  type FoodOrder,
  type FoodOrderItem,
  type FoodOrderStatus,
  type FoodProduct,
} from "@workspace/db";
import { CreateFoodOrderBody } from "@workspace/api-zod";

type Database = NonNullable<typeof db>;
type ParsedFoodOrderInput = ReturnType<typeof CreateFoodOrderBody.parse>;

export class FoodOrderError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "FoodOrderError";
  }
}

const seedProducts: (typeof foodProductsTable.$inferInsert)[] = [
  {
    id: "p1",
    category: "Пицца",
    title: "Омская с ветчиной",
    description: "Сливочный соус, ветчина, шампиньоны, моцарелла",
    weightGrams: 620,
    basePrice: 629,
    modifiers: ["Размер 30 см", "Тонкое тесто"],
    modifierPrices: {
      "Размер 25 см": -100,
      "Размер 35 см": 180,
      "Дополнительный сыр": 65,
      Шампиньоны: 65,
    },
    inStock: true,
    ingredients: [
      { name: "Тесто", amount: 280, unit: "г" },
      { name: "Моцарелла", amount: 120, unit: "г" },
      { name: "Ветчина", amount: 90, unit: "г" },
      { name: "Шампиньоны", amount: 60, unit: "г" },
    ],
  },
  {
    id: "p2",
    category: "Пицца",
    title: "Томаты и базилик",
    description: "Томатный соус, моцарелла, томаты и базилик",
    weightGrams: 580,
    basePrice: 579,
    modifiers: ["Размер 30 см", "Тонкое тесто"],
    modifierPrices: { "Размер 25 см": -100, "Размер 35 см": 180 },
    inStock: true,
    ingredients: [
      { name: "Тесто", amount: 270, unit: "г" },
      { name: "Моцарелла", amount: 130, unit: "г" },
      { name: "Томаты", amount: 100, unit: "г" },
    ],
  },
  {
    id: "b1",
    category: "Выпечка",
    title: "Слойка с вишней",
    description: "Хрустящее тесто и яркая вишнёвая начинка",
    weightGrams: 130,
    basePrice: 119,
    modifiers: [],
    modifierPrices: {},
    inStock: true,
    ingredients: [
      { name: "Слоёное тесто", amount: 90, unit: "г" },
      { name: "Вишня", amount: 35, unit: "г" },
    ],
  },
  {
    id: "g1",
    category: "Гриль",
    title: "Куриный шашлык",
    description: "Сочный шашлык с лавашом и соусом",
    weightGrams: 330,
    basePrice: 459,
    modifiers: [],
    modifierPrices: {},
    inStock: true,
    ingredients: [
      { name: "Курица", amount: 220, unit: "г" },
      { name: "Лаваш", amount: 60, unit: "г" },
    ],
  },
  {
    id: "s1",
    category: "Свой магазин",
    title: "Сырники, 3 шт.",
    description: "Творог, ваниль, сметана отдельно",
    weightGrams: 240,
    basePrice: 289,
    modifiers: [],
    modifierPrices: {},
    inStock: true,
    ingredients: [{ name: "Творог", amount: 180, unit: "г" }],
  },
  {
    id: "d1",
    category: "Напитки",
    title: "Лимонад тархун",
    description: "Освежающий лимонад собственного приготовления",
    weightGrams: 450,
    basePrice: 179,
    modifiers: [],
    modifierPrices: {},
    inStock: true,
    ingredients: [{ name: "Тархун", amount: 8, unit: "г" }],
  },
];

const seedZones: (typeof foodZonesTable.$inferInsert)[] = [
  { id: "center", districtName: "Центральный", minFreeAmount: 900, deliveryFee: 149, avgMinutes: 35 },
  { id: "soviet", districtName: "Советский", minFreeAmount: 1100, deliveryFee: 179, avgMinutes: 45 },
  { id: "okt", districtName: "Октябрьский", minFreeAmount: 1000, deliveryFee: 159, avgMinutes: 40 },
  { id: "kirov", districtName: "Кировский", minFreeAmount: 1200, deliveryFee: 199, avgMinutes: 50 },
  { id: "lenin", districtName: "Ленинский", minFreeAmount: 1000, deliveryFee: 159, avgMinutes: 42 },
];

function requireDatabase(): Database {
  if (!databaseConfigured || !db) {
    throw new FoodOrderError("Серверное хранилище заказов не настроено.", 503);
  }
  return db;
}

export async function ensureFoodCatalog(): Promise<void> {
  const database = requireDatabase();
  await database.insert(foodProductsTable).values(seedProducts).onConflictDoNothing();
  await database.insert(foodZonesTable).values(seedZones).onConflictDoNothing();
}

function toApiProduct(product: FoodProduct) {
  return {
    id: product.id,
    category: product.category,
    title: product.title,
    description: product.description,
    weightGrams: product.weightGrams,
    basePrice: product.basePrice,
    modifiers: product.modifiers,
    modifierPrices: product.modifierPrices,
    inStock: product.inStock,
    ingredients: product.ingredients,
  };
}

function toApiOrder(order: FoodOrder) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    customerPhone: order.customerPhone,
    customerName: order.customerName,
    deliveryType: order.deliveryType,
    districtName: order.districtName,
    address: order.address,
    pickupPoint: order.pickupPoint,
    scheduledFor: order.scheduledFor,
    items: order.items,
    paymentMethod: order.paymentMethod,
    cashChangeFrom: order.cashChangeFrom,
    bonusSpent: order.bonusSpent,
    bonusEarned: order.bonusEarned,
    totalPrice: order.totalPrice,
    status: order.status,
    courierName: order.courierName,
    createdAt: order.createdAt.toISOString(),
  };
}

export async function getFoodCatalog() {
  if (databaseConfigured) await ensureFoodCatalog();
  const database = requireDatabase();
  const [products, zones] = await Promise.all([
    database.select().from(foodProductsTable).orderBy(asc(foodProductsTable.id)),
    database.select().from(foodZonesTable).orderBy(asc(foodZonesTable.id)),
  ]);
  return {
    products: products.map(toApiProduct),
    zones,
  };
}

function normalizePhone(phone: string): string {
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 10) digits = `7${digits}`;
  if (digits.length === 11 && digits.startsWith("8")) digits = `7${digits.slice(1)}`;
  if (digits.length !== 11 || !digits.startsWith("7")) {
    throw new FoodOrderError("Укажите номер телефона в формате +7 900 000-00-00.", 400);
  }
  return `+${digits}`;
}

const pizzaSizes = new Set(["Размер 25 см", "Размер 30 см", "Размер 35 см"]);
const pizzaDoughs = new Set(["Тонкое тесто", "Пышное тесто"]);

function priceFoodItem(product: FoodProduct, modifiers: string[]): number {
  const normalized = modifiers.map((modifier) => modifier.trim());
  if (normalized.some((modifier) => !modifier) || new Set(normalized).size !== normalized.length) {
    throw new FoodOrderError("В настройках товара есть повторяющиеся или пустые добавки.", 400);
  }

  if (product.category === "Пицца") {
    const sizes = normalized.filter((value) => pizzaSizes.has(value));
    const doughs = normalized.filter((value) => pizzaDoughs.has(value));
    const addOns = normalized.filter((value) => !pizzaSizes.has(value) && !pizzaDoughs.has(value));
    if (sizes.length !== 1 || doughs.length !== 1 || addOns.length > 1) {
      throw new FoodOrderError("Выберите размер и тесто, а также не больше одной добавки.", 400);
    }
  } else if (normalized.length > 0) {
    throw new FoodOrderError("Для этого товара нельзя выбрать дополнительные опции.", 400);
  }

  const allowed = new Set([...product.modifiers, ...Object.keys(product.modifierPrices)]);
  for (const modifier of normalized) {
    if (
      !allowed.has(modifier) &&
      !(product.category === "Пицца" && pizzaDoughs.has(modifier))
    ) {
      throw new FoodOrderError(`Опция «${modifier}» недоступна для товара «${product.title}».`, 400);
    }
  }

  const price =
    product.basePrice +
    normalized.reduce((sum, modifier) => sum + (product.modifierPrices[modifier] ?? 0), 0);
  if (!Number.isSafeInteger(price) || price < 1) {
    throw new FoodOrderError("Не удалось рассчитать стоимость товара.", 400);
  }
  return price;
}

function toApiOrderItem(
  product: FoodProduct,
  input: ParsedFoodOrderInput["items"][number],
): FoodOrderItem {
  return {
    productId: product.id,
    title: product.title,
    quantity: input.quantity,
    unitPrice: priceFoodItem(product, input.modifiers),
    modifiers: input.modifiers.map((modifier) => modifier.trim()),
  };
}

export async function createFoodOrder(input: ParsedFoodOrderInput) {
  await ensureFoodCatalog();
  const database = requireDatabase();
  const customerPhone = normalizePhone(input.customerPhone);
  const customerName = input.customerName.trim();
  const districtName = input.districtName.trim();
  if (!customerName || !districtName || !input.scheduledFor.trim()) {
    throw new FoodOrderError("Заполните имя, район и время заказа.", 400);
  }
  if (input.deliveryType === "delivery" && !input.address.trim()) {
    throw new FoodOrderError("Для доставки укажите адрес.", 400);
  }
  if (input.deliveryType === "pickup" && !input.pickupPoint.trim()) {
    throw new FoodOrderError("Выберите точку самовывоза.", 400);
  }

  const productIds = [...new Set(input.items.map((item) => item.productId))].sort();
  const created = await database.transaction(async (transaction) => {
    const products = await transaction
      .select()
      .from(foodProductsTable)
      .where(inArray(foodProductsTable.id, productIds))
      .orderBy(asc(foodProductsTable.id))
      .for("update");
    const productsById = new Map(products.map((product) => [product.id, product]));
    const orderItems = input.items.map((item) => {
      const product = productsById.get(item.productId);
      if (!product) throw new FoodOrderError("Один из товаров больше не найден.", 409);
      if (!product.inStock) {
        throw new FoodOrderError(`Товар «${product.title}» временно закончился.`, 409);
      }
      return toApiOrderItem(product, item);
    });
    const [zone] = await transaction
      .select()
      .from(foodZonesTable)
      .where(eq(foodZonesTable.districtName, districtName))
      .limit(1);
    if (!zone) throw new FoodOrderError("Выберите район доставки из списка.", 400);

    const subtotal = orderItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const pickupDiscount = input.deliveryType === "pickup" ? Math.round(subtotal * 0.1) : 0;
    const deliveryFee =
      input.deliveryType === "delivery" && subtotal < zone.minFreeAmount
        ? zone.deliveryFee
        : 0;
    const eligibleForBonuses = Math.max(0, subtotal - pickupDiscount);

    await transaction
      .insert(foodCustomersTable)
      .values({
        phone: customerPhone,
        name: customerName,
        bonusBalance: 250,
        ordersCount: 0,
        lastAddress: "",
      })
      .onConflictDoNothing();
    const [customer] = await transaction
      .select()
      .from(foodCustomersTable)
      .where(eq(foodCustomersTable.phone, customerPhone))
      .for("update");
    if (!customer) throw new FoodOrderError("Не удалось загрузить бонусный счёт.", 500);

    const bonusSpent = input.useBonuses
      ? Math.min(customer.bonusBalance, Math.floor(eligibleForBonuses / 10))
      : 0;
    const totalPrice = Math.max(0, subtotal + deliveryFee - pickupDiscount - bonusSpent);
    const bonusEarned = Math.floor(totalPrice * 0.05);
    const [updatedCustomer] = await transaction
      .update(foodCustomersTable)
      .set({
        name: customerName,
        bonusBalance: customer.bonusBalance - bonusSpent,
        ordersCount: sql`${foodCustomersTable.ordersCount} + 1`,
        lastAddress:
          input.deliveryType === "delivery"
            ? input.address.trim()
            : customer.lastAddress,
        updatedAt: new Date(),
      })
      .where(eq(foodCustomersTable.phone, customerPhone))
      .returning({ bonusBalance: foodCustomersTable.bonusBalance });
    if (!updatedCustomer) throw new FoodOrderError("Не удалось обновить бонусный счёт.", 500);

    const [order] = await transaction
      .insert(foodOrdersTable)
      .values({
        orderNumber: `OV-${randomUUID().slice(0, 8).toUpperCase()}`,
        customerPhone,
        customerName,
        deliveryType: input.deliveryType,
        districtName,
        address: input.deliveryType === "delivery" ? input.address.trim() : "",
        pickupPoint: input.deliveryType === "pickup" ? input.pickupPoint.trim() : "",
        scheduledFor: input.scheduledFor.trim(),
        items: orderItems,
        paymentMethod: input.paymentMethod,
        cashChangeFrom:
          input.paymentMethod === "cash" ? input.cashChangeFrom : null,
        bonusSpent,
        bonusEarned,
        totalPrice,
        status: "ordered",
        courierName: "Илья",
      })
      .returning();
    if (!order) throw new FoodOrderError("Не удалось сохранить заказ.", 500);
    return order;
  });

  return toApiOrder(created);
}

export async function listFoodOrders() {
  const rows = await requireDatabase()
    .select()
    .from(foodOrdersTable)
    .orderBy(desc(foodOrdersTable.createdAt))
    .limit(250);
  return rows.map(toApiOrder);
}

const allowedTransitions: Record<FoodOrderStatus, readonly FoodOrderStatus[]> = {
  ordered: ["cooking", "cancelled"],
  cooking: ["ready", "cancelled"],
  ready: ["delivering", "completed", "cancelled"],
  delivering: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export async function updateFoodOrderStatus(
  id: string,
  status: FoodOrderStatus,
) {
  const database = requireDatabase();
  const updated = await database.transaction(async (transaction) => {
    const [existing] = await transaction
      .select()
      .from(foodOrdersTable)
      .where(eq(foodOrdersTable.id, id))
      .for("update");
    if (!existing) return null;

    if (existing.status !== status) {
      if (!allowedTransitions[existing.status].includes(status)) {
        throw new FoodOrderError(
          `Нельзя изменить статус «${existing.status}» на «${status}».`,
          400,
        );
      }

      if (status === "cancelled" && existing.bonusSpent > 0) {
        await transaction
          .update(foodCustomersTable)
          .set({
            bonusBalance: sql`${foodCustomersTable.bonusBalance} + ${existing.bonusSpent}`,
            updatedAt: new Date(),
          })
          .where(eq(foodCustomersTable.phone, existing.customerPhone));
      }
    }

    if (
      status === "completed" &&
      existing.status !== "cancelled" &&
      existing.bonusAwardedAt === null
    ) {
      await transaction
        .update(foodCustomersTable)
        .set({
          bonusBalance: sql`${foodCustomersTable.bonusBalance} + ${existing.bonusEarned}`,
          updatedAt: new Date(),
        })
        .where(eq(foodCustomersTable.phone, existing.customerPhone));
    }

    const [order] = await transaction
      .update(foodOrdersTable)
      .set({
        status,
        bonusAwardedAt:
          status === "completed" && existing.bonusAwardedAt === null
            ? new Date()
            : existing.bonusAwardedAt,
      })
      .where(eq(foodOrdersTable.id, id))
      .returning();
    return order ?? null;
  });
  return updated ? toApiOrder(updated) : null;
}

export async function updateFoodProductStock(id: string, inStock: boolean) {
  const database = requireDatabase();
  const [product] = await database
    .update(foodProductsTable)
    .set({ inStock })
    .where(eq(foodProductsTable.id, id))
    .returning();
  return product ? toApiProduct(product) : null;
}
