import { describe, expect, it } from "vitest";
import { DEFAULT_TEMPLATES, chooseTemplate, fill, renderTemplate } from "./templates";

const vars = { customerName: "Olivia Kim", amountMinor: 4900, currency: "USD", planName: "Pro plan", cardLast4: "4242", merchantName: "Northwind", updateLink: "https://app.example/u/abc" };

describe("renderTemplate", () => {
  const friendly = DEFAULT_TEMPLATES.find((t) => t.key === "tpl_failed_friendly")!;

  it("fills variables in subject and body", () => {
    const r = renderTemplate(friendly, vars);
    expect(r.subject).toBe("Quick heads-up about your Pro plan payment");
    expect(r.text).toContain("Hi Olivia,");
    expect(r.text).toContain("$49.00");
  });
  it("turns a [text](link) paragraph into a button in HTML and a plain link in text", () => {
    const r = renderTemplate(friendly, vars, { primary: "#ff0055" });
    expect(r.html).toContain('href="https://app.example/u/abc"');
    expect(r.html).toContain("background:#ff0055");
    expect(r.text).toContain("Update payment method: https://app.example/u/abc");
  });
  it("escapes customer data in HTML", () => {
    const r = renderTemplate(friendly, { ...vars, customerName: '<script>alert("x")</script>' });
    expect(r.html).not.toContain("<script>");
  });
  it("ignores unsafe button links and brand colours", () => {
    const r = renderTemplate({ channel: "email", subject: "x", body: "[Click](javascript:alert(1))" }, vars, { primary: "red;background:url(x)" });
    expect(r.html).not.toContain("javascript:");
    expect(r.html).not.toContain("url(x)");
  });
  it("leaves unknown variables visible", () => {
    expect(fill("Hi {{nope}}", vars)).toBe("Hi {{nope}}");
  });
  it("renders SMS as plain text only", () => {
    const r = renderTemplate(DEFAULT_TEMPLATES.find((t) => t.key === "tpl_sms")!, vars);
    expect(r.html).toBeUndefined();
    expect(r.text).toContain("$49.00");
  });
  it("has no em dashes in any default template", () => {
    for (const t of DEFAULT_TEMPLATES) expect(`${t.subject ?? ""}${t.body}`).not.toMatch(/—/);
  });
});

describe("chooseTemplate", () => {
  it("uses the step's template for a normal reminder", () => {
    expect(chooseTemplate(DEFAULT_TEMPLATES, { purpose: "message", channel: "email", stepTemplateKey: "tpl_second" })?.key).toBe("tpl_second");
  });
  it("switches to the card update template when the engine asks for a new card", () => {
    expect(chooseTemplate(DEFAULT_TEMPLATES, { purpose: "card_update_link", channel: "email", stepTemplateKey: "tpl_second" })?.key).toBe("tpl_update");
  });
  it("uses the 3DS template for authentication", () => {
    expect(chooseTemplate(DEFAULT_TEMPLATES, { purpose: "auth_link", channel: "email" })?.key).toBe("tpl_sca");
  });
  it("picks the customer's language when a translation exists", () => {
    expect(chooseTemplate(DEFAULT_TEMPLATES, { purpose: "message", channel: "email", stepTemplateKey: "tpl_failed_friendly", locale: "es-MX" })?.key).toBe("tpl_failed_es");
    expect(chooseTemplate(DEFAULT_TEMPLATES, { purpose: "message", channel: "email", stepTemplateKey: "tpl_failed_friendly", locale: "de-DE" })?.key).toBe("tpl_failed_de");
  });
  it("falls back to English", () => {
    expect(chooseTemplate(DEFAULT_TEMPLATES, { purpose: "message", channel: "email", stepTemplateKey: "tpl_second", locale: "ja" })?.key).toBe("tpl_second");
  });
  it("uses the SMS template for SMS steps", () => {
    expect(chooseTemplate(DEFAULT_TEMPLATES, { purpose: "message", channel: "sms" })?.key).toBe("tpl_sms");
  });
});
