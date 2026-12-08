import type { Metadata } from "next";
import { STORE } from "@/lib/config";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <div className="wrap prose" style={{ maxWidth: 780, paddingBlock: "48px 96px" }}>
      <h1>Privacy</h1>
      <h2>Orders</h2>
      <p>When you order, we collect your name, contact details and billing address so we can process your order and arrange collection. We keep order records as required for accounting and tax purposes.</p>
      <p>Card payments are handled by myPOS, who receive your payment details directly on their secure payment page. We don&apos;t see or store your card number.</p>
      <h2>Enquiries</h2>
      <p>When you send us a message or ask for a quote, we receive your name, email, location and any answers you gave, and use them only to respond to you.</p>
      <p>Questions typed into the online consultation are answered by an AI assistant from our AI provider, Anthropic, guided by our specialists&apos; knowledge. Please don&apos;t include sensitive personal information.</p>
      <h2>Your browser</h2>
      <p>Your basket is stored in your own browser so it&apos;s still there when you come back. We don&apos;t use advertising cookies.</p>
      <h2>Your rights</h2>
      <p>We never sell your data. To see, correct or delete the information we hold about you, email {STORE.email}.</p>
    </div>
  );
}
