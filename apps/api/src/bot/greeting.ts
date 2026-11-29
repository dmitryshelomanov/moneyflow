import { formatStartGreeting } from "../bot-messages.js";
import { env } from "../env.js";
import { getBalance, getSettings } from "../services/money.js";

export function buildStartGreetingText(): string {
  const s = getSettings();
  const balance = getBalance();
  const webUrl = `${env.WEB_ORIGIN.replace(/\/$/, "")}/k/${env.ACCESS_KEY}/`;
  return formatStartGreeting({
    balance,
    currency: s.currency,
    webUrl,
  });
}
