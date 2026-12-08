import { NextResponse } from "next/server";
import { getMarket, marketFromHost } from "@/lib/site";

// myPOS sends the customer here when they cancel on the payment page. Nothing was charged.
function handle() {
  return NextResponse.redirect(new URL("/checkout?cancelled=1", getMarket(marketFromHost()).url), 303);
}

export const GET = handle;
export const POST = handle;
