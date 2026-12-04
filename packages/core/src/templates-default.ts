// Default message templates every merchant starts with. Merchants edit their
// own copies; these are only the starting point. Variables in {{double braces}}
// are filled per customer by renderTemplate().

export type TemplateChannel = "email" | "sms" | "whatsapp";
export type TemplateTone = "friendly" | "neutral" | "urgent";

export interface TemplateDef {
  key: string;
  name: string;
  channel: TemplateChannel;
  locale: string;
  tone: TemplateTone;
  subject?: string;
  preheader?: string;
  body: string;
}

export const DEFAULT_TEMPLATES: TemplateDef[] = [
    {
      key: "tpl_failed_friendly", name: "Payment failed (friendly)", channel: "email", locale: "en", tone: "friendly",
      subject: "Quick heads-up about your {{plan_name}} payment",
      preheader: "Nothing is lost. It takes 30 seconds to fix.",
      body: "Hi {{customer.first_name}},\n\nWe tried to charge {{amount}} for your {{plan_name}} subscription, but your bank declined it. These things happen, and often it's just a temporary hiccup.\n\nYou can update your card in about 30 seconds:\n\n[Update payment method]({{update_link}})\n\nWe'll automatically try again in a couple of days, so if you've already sorted it, there's nothing else to do.\n\nThanks for being with us,\n{{merchant.name}}",
    },
    {
      key: "tpl_second", name: "Second reminder", channel: "email", locale: "en", tone: "neutral",
      subject: "Your {{plan_name}} payment is still outstanding",
      preheader: "Update your card to keep your account active.",
      body: "Hi {{customer.first_name}},\n\nJust following up. Your payment of {{amount}} still hasn't gone through. To keep your {{merchant.name}} account running smoothly, please update your payment details:\n\n[Update payment method]({{update_link}})\n\nQuestions? Just reply to this email.\n\n{{merchant.name}}",
    },
    {
      key: "tpl_update", name: "Card needs updating", channel: "email", locale: "en", tone: "neutral",
      subject: "Action needed: update your card for {{merchant.name}}",
      preheader: "Your card ending {{card.last4}} can't be charged.",
      body: "Hi {{customer.first_name}},\n\nThe card ending in {{card.last4}} can no longer be charged for your {{plan_name}} plan ({{amount}}).\n\n[Add a new card]({{update_link}})\n\nThe link opens a secure page hosted by our payment provider. We never see your card details.\n\n{{merchant.name}}",
    },
    {
      key: "tpl_final", name: "Final notice", channel: "email", locale: "en", tone: "urgent",
      subject: "Last chance: your {{merchant.name}} access pauses in 7 days",
      preheader: "Update your card to keep everything as it is.",
      body: "Hi {{customer.first_name}},\n\nWe've been unable to collect {{amount}} for your {{plan_name}} subscription. Unless the payment goes through, your access will pause on {{pause_date}}.\n\n[Update payment method]({{update_link}})\n\nIf you meant to cancel, no action is needed.\n\n{{merchant.name}}",
    },
    {
      key: "tpl_sca", name: "Authenticate your payment (SCA)", channel: "email", locale: "en", tone: "neutral",
      subject: "Your bank needs you to confirm a payment",
      preheader: "One tap to approve {{amount}}.",
      body: "Hi {{customer.first_name}},\n\nYour bank requires an extra security check before we can process {{amount}} for {{plan_name}}.\n\n[Confirm payment]({{update_link}})\n\nThis takes a few seconds and is handled securely by your bank.\n\n{{merchant.name}}",
    },
    {
      key: "tpl_expiring", name: "Card expiring soon (pre-dunning)", channel: "email", locale: "en", tone: "friendly",
      subject: "Your card ending {{card.last4}} expires soon",
      preheader: "Avoid any interruption to {{plan_name}}.",
      body: "Hi {{customer.first_name}},\n\nThe card on file for your {{plan_name}} subscription expires at the end of {{card.exp}}. Add a new one now so there's no interruption:\n\n[Update card]({{update_link}})\n\n{{merchant.name}}",
    },
    {
      key: "tpl_sms", name: "SMS reminder", channel: "sms", locale: "en", tone: "neutral",
      body: "{{merchant.name}}: your payment of {{amount}} didn't go through. Update your card securely: {{short_link}} Reply STOP to opt out.",
    },
    {
      key: "tpl_whatsapp", name: "WhatsApp reminder", channel: "whatsapp", locale: "en", tone: "friendly",
      body: "Hi {{customer.first_name}} 👋 Your {{merchant.name}} payment of {{amount}} couldn't be processed. You can update your card here: {{short_link}}",
    },
    {
      key: "tpl_failed_es", name: "Pago fallido (amigable)", channel: "email", locale: "es", tone: "friendly",
      subject: "Un aviso rápido sobre tu pago de {{plan_name}}",
      preheader: "Solo toma 30 segundos solucionarlo.",
      body: "Hola {{customer.first_name}},\n\nIntentamos cobrar {{amount}} por tu suscripción {{plan_name}}, pero tu banco lo rechazó.\n\n[Actualizar método de pago]({{update_link}})\n\nVolveremos a intentarlo automáticamente en unos días.\n\n{{merchant.name}}",
    },
    {
      key: "tpl_failed_de", name: "Zahlung fehlgeschlagen", channel: "email", locale: "de", tone: "neutral",
      subject: "Kurzer Hinweis zu deiner {{plan_name}}-Zahlung",
      preheader: "In 30 Sekunden erledigt.",
      body: "Hallo {{customer.first_name}},\n\nwir konnten {{amount}} für dein {{plan_name}}-Abo nicht einziehen.\n\n[Zahlungsmethode aktualisieren]({{update_link}})\n\nWir versuchen es in ein paar Tagen automatisch erneut.\n\n{{merchant.name}}",
    },
  ];
