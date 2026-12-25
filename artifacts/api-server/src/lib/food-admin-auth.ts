import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { adminLoginConfigured, passwordMatches } from "./admin-auth";

const COOKIE_NAME = "omskvkus_admin";
const COOKIE_PATH = "/api";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export function foodAdminLoginConfigured(): boolean {
  return adminLoginConfigured();
}

function signature(expiresAt: string): string | null {
  const secret = process.env.SESSION_SECRET;
  if (!secret) return null;
  return createHmac("sha256", secret).update(`omskvkus:${expiresAt}`).digest("base64url");
}

function constantTimeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function validCookie(value: string | undefined): boolean {
  if (!value || !foodAdminLoginConfigured()) return false;
  const separator = value.indexOf(".");
  if (separator < 1) return false;
  const expiresAt = value.slice(0, separator);
  const expiry = Number(expiresAt);
  if (!Number.isSafeInteger(expiry) || expiry <= Date.now()) return false;
  const supplied = value.slice(separator + 1);
  const expected = signature(expiresAt);
  return Boolean(expected && constantTimeEqual(supplied, expected));
}

export function isFoodAdminRequest(request: Request): boolean {
  return validCookie(request.cookies?.[COOKIE_NAME]);
}

export function requireFoodAdmin(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  if (!foodAdminLoginConfigured()) {
    response.status(503).json({
      error: "Настройте ADMIN_PASSWORD и SESSION_SECRET, чтобы открыть панели команды.",
    });
    return;
  }
  if (!isFoodAdminRequest(request)) {
    response.status(401).json({ error: "Для доступа войдите в панель ОмскВкус." });
    return;
  }
  next();
}

export function foodPasswordMatches(candidate: string): boolean {
  return passwordMatches(candidate);
}

export function setFoodAdminSession(response: Response): void {
  const expiresAt = String(Date.now() + SESSION_TTL_MS);
  const signed = signature(expiresAt);
  if (!signed) throw new Error("SESSION_SECRET is required to issue a food admin session.");
  response.cookie(COOKIE_NAME, `${expiresAt}.${signed}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: SESSION_TTL_MS,
    path: COOKIE_PATH,
  });
}

export function clearFoodAdminSession(response: Response): void {
  response.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: COOKIE_PATH,
  });
}
