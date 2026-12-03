import "server-only";
import { CONTACT_EMAIL } from "@/content/marketing";
import { SITE_URL } from "@/lib/siteUrl";
import { EMAIL_LOGO_HEIGHT, EMAIL_LOGO_PNG_BASE64, EMAIL_LOGO_WIDTH } from "@/server/email/brandLogo";
import type { OutgoingEmail } from "@/server/email/resend";

/**
 * The pieces every customer email shares, so they look and behave the same: the colored logo at
 * the top of the card, one full-width button, and a closing "reply to this email" note. Replies go
 * to CONTACT_EMAIL (set as Reply-To by `withBrand`).
 */

export const LOGO_CID = "cm-logo";

const BRAND_PURPLE = "#7446f0";

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** First row of the white card: the colored Colorful Memories logo, sent as an inline image. */
export function logoRowHtml(): string {
  return `<tr>
              <td style="padding:28px 32px 0;">
                <img src="cid:${LOGO_CID}" width="${EMAIL_LOGO_WIDTH}" height="${EMAIL_LOGO_HEIGHT}" alt="Colorful Memories" style="display:block;border:0;outline:none;text-decoration:none;width:${EMAIL_LOGO_WIDTH}px;max-width:100%;height:auto;">
              </td>
            </tr>`;
}

/**
 * A full-width button. Built as a table cell (not just a styled link) so Outlook and Gmail keep the
 * width and the whole bar is tappable. `label` and `url` are plain text; they are escaped here.
 */
export function ctaButtonHtml(url: string, label: string): string {
  const href = escapeAttr(url);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;">
                  <tr>
                    <td align="center" bgcolor="${BRAND_PURPLE}" style="background:${BRAND_PURPLE};border-radius:999px;">
                      <a href="${href}" style="display:block;width:100%;box-sizing:border-box;padding:14px 24px;color:#ffffff;text-decoration:none;font-weight:600;font-size:16px;line-height:1.25;text-align:center;border-radius:999px;">${escapeText(label)}</a>
                    </td>
                  </tr>
                </table>`;
}

export const REPLY_NOTE = "Have questions? Reply directly to this email and we'll help.";

/** How the site is named under the reply note. */
export const SITE_LABEL = "ColorfulMemories.net";

/** The reply note and site link as the plain-text version of an email ends. */
export const REPLY_NOTE_TEXT = `${REPLY_NOTE}\n${SITE_LABEL}: ${SITE_URL}`;

/** Last row of the white card: the reply note and a link to the site, centered under a thin rule. */
export function replyNoteRowHtml(): string {
  return `<tr>
              <td align="center" style="padding:0 32px 28px;text-align:center;">
                <p style="margin:0;padding-top:20px;border-top:1px solid #e5e7eb;font-size:14px;line-height:1.5;color:#475569;text-align:center;">${escapeText(REPLY_NOTE)}</p>
                <p style="margin:6px 0 0;font-size:14px;line-height:1.5;text-align:center;"><a href="${escapeAttr(SITE_URL)}" style="color:${BRAND_PURPLE};font-weight:600;text-decoration:none;">${SITE_LABEL}</a></p>
              </td>
            </tr>`;
}

/** The inline logo image the `cid:` reference in `logoRowHtml` points at. */
export function logoAttachment(): NonNullable<OutgoingEmail["attachments"]>[number] {
  return {
    filename: "colorful-memories.png",
    content: Buffer.from(EMAIL_LOGO_PNG_BASE64, "base64"),
    contentId: LOGO_CID,
    contentType: "image/png",
  };
}

/**
 * Finishes a customer email: replies go to our inbox, the logo is attached, and the plain-text
 * version ends with the reply note and site link too. Leaves an existing Reply-To or logo attachment alone.
 */
export function withBrand(message: OutgoingEmail): OutgoingEmail {
  const attachments = message.attachments ?? [];
  const hasLogo = attachments.some((a) => a.contentId === LOGO_CID);
  return {
    ...message,
    text: message.text.includes(REPLY_NOTE) ? message.text : `${message.text.trimEnd()}\n\n${REPLY_NOTE_TEXT}`,
    replyTo: message.replyTo ?? CONTACT_EMAIL,
    attachments: hasLogo ? attachments : [logoAttachment(), ...attachments],
  };
}
