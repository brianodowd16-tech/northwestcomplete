import "server-only";
import { cookies } from "next/headers";
import { ADMIN_COOKIE, checkAdminSession } from "./tokens";

export async function isAdmin(): Promise<boolean> {
  return checkAdminSession((await cookies()).get(ADMIN_COOKIE)?.value);
}
