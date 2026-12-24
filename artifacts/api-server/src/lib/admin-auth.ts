import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const COOKIE_NAME = "irtysh_admin";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export function adminLoginConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.SESSION_SECRET);
}

function signature(expiresAt: string): string | null {
  const secret = process.env.SESSION_SECRET;
  if (!secret) return null;
  return createHmac("sha256", secret).update(expiresAt).digest("base64url");
}

function constantTimeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function validCookie(value: string | undefined): boolean {
  if (!value || !adminLoginConfigured()) return false;
  const separator = value.indexOf(".");
  if (separator < 1) return false;
  const expiresAt = value.slice(0, separator);
  const suppliedSignature = value.slice(separator + 1);
  const expiry = Number(expiresAt);
  if (!Number.isSafeInteger(expiry) || expiry <= Date.now()) return false;
  const expected = signature(expiresAt);
  return Boolean(expected && constantTimeEqual(suppliedSignature, expected));
}

export function isAdminRequest(request: Request): boolean {
  return validCookie(request.cookies?.[COOKIE_NAME]);
}

export function requireAdmin(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  if (!isAdminRequest(request)) {
    response.status(401).json({ error: "Для доступа войдите в режим администратора." });
    return;
  }
  next();
}

export function setAdminSession(response: Response): void {
  const expiresAt = String(Date.now() + SESSION_TTL_MS);
  const signed = signature(expiresAt);
  if (!signed) throw new Error("SESSION_SECRET is required to issue an admin session.");
  response.cookie(COOKIE_NAME, `${expiresAt}.${signed}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: SESSION_TTL_MS,
    path: "/api/admin",
  });
}

export function clearAdminSession(response: Response): void {
  response.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/admin",
  });
}

export function passwordMatches(candidate: string): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  return Boolean(expected && constantTimeEqual(candidate, expected));
}
