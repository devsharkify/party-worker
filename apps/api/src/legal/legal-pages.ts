import { escapeHtml } from "../share/redirect.controller";

export const PRIVACY_UPDATED = "30 December 2026";
const PUBLISHER = "Sharkify Technology Private Limited";

export interface LegalPageOptions {
  /** Address people can write to. Empty until the office sets SUPPORT_EMAIL. */
  supportEmail: string;
  webAppUrl: string;
}

const list = (items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;

function contact(supportEmail: string): string {
  if (!supportEmail) return "Speak to your area leader or the party office.";
  const email = escapeHtml(supportEmail);
  return `Write to <a href="mailto:${email}">${email}</a>.`;
}

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} | myTRS</title>
<style>
body{margin:0;background:#fff;color:#1c1c1e;font:17px/1.6 "Anek Telugu","Noto Sans Telugu",system-ui,sans-serif}
main{max-width:44rem;margin:0 auto;padding:2rem 1.25rem 4rem}
h1{font-size:2rem;line-height:1.2;margin:0 0 .5rem}h2{font-size:1.25rem;margin:2rem 0 .5rem}
.brand{color:#b3125e;font-weight:700}.muted{color:#5b5b60}a{color:#b3125e}li{margin:.35rem 0}
.button{display:inline-block;background:#b3125e;color:#fff;padding:.75rem 1.25rem;border-radius:.75rem;text-decoration:none;font-weight:700}
</style></head><body><main><p class="brand">myTRS</p>${body}</main></body></html>`;
}

const KEPT = [
  "Voter visits, surveys, contacts and complaints you recorded.",
  "The log of who opened the voter list. It keeps a short code, not your name, so misuse can still be found.",
  "Videos, pictures and event photos you gave to the party.",
  "Membership payments: the amount, date and payment reference.",
];

export function privacyPage({ supportEmail, webAppUrl }: LegalPageOptions): string {
  return page(
    "Privacy policy",
    `<h1>Privacy policy</h1><p class="muted">Last updated: ${PRIVACY_UPDATED}</p>
<p>myTRS is an app for party workers. ${PUBLISHER} publishes it and runs it for the party. This page says what we collect, why, and how you can remove it. The app is for people aged 18 or over.</p>
<h2>What we collect</h2>${list([
      "<b>You:</b> your name, mobile number, photo, area, party role, language, and the skills and notes you add to your profile.",
      "<b>Your social accounts, if you link them:</b> the account name and the permission to post. We never see your password. Nothing is posted until you tap Post.",
      "<b>Location, only if you allow it:</b> to set your constituency, to check you in at events, to add a place to a complaint or a voter visit, and to show leaders where you are while you are on field duty. The app does not read your location in the background.",
      "<b>Photos and videos you choose</b> for your banner, event albums, complaints or content you send.",
      "<b>What you do in the app:</b> shares, points, event replies, poll answers, tasks and the reach of your links.",
      "<b>Membership payments:</b> amount, date and reference. Card and UPI details go to the payment company, not to us.",
      "<b>Technical data:</b> your internet address, used to stop misuse of sign-in. When someone opens a link you shared, we keep a scrambled code made from their internet address and browser, only to count each person once.",
      "<b>Your phone's notification address</b>, so we can send you alerts.",
    ])}
<h2>Voters and citizens</h2><p>For MLC elections, workers can also note the name and mobile number of graduates and teachers who agree to it, whether they support the party, whether they are on the MLC voter list, whether they have voted, and a short note. They can ask the worker to remove this at any time.</p><p>Workers with permission can see voter list details and record visits, surveys and complaints. These can include a person's name, phone number, address, religion, caste and political opinion. Only workers given access can open the voter list, and the app records who opened it. Visits, contacts and complaints are seen by the workers and leaders of that area. A voter or citizen can ask us to show, correct or remove what we hold.</p>
<h2>Why we use it</h2>${list([
      "To sign you in and run the app.",
      "To put your name and photo on the banners you share.",
      "To post for you on your own accounts, when you tap Post.",
      "To organise party work, events, complaints and points.",
      "To keep the app safe and stop misuse.",
    ])}<p>We do not sell your data and we do not show other companies' ads.</p>
<h2>Who can see it</h2><p>Your leaders and the head office see your name, number, role and activity. Other workers can see your name, photo and points on leaderboards.</p>
<p>These companies handle data for us, only to run the service: our hosting company, SMS and WhatsApp code senders, Google and Expo for notifications and app updates, Postiz, Meta and YouTube for posts you approve, Razorpay for payments, Sarvam AI for language tools, and storage companies for photos and videos. We also share data when the law requires it.</p>
<h2>How long we keep it</h2><p>We keep your data while you have an account. When you delete the account, your personal data is removed at once. Safety copies are overwritten within 14 days. Some party records stay, without your name or number:</p>${list(KEPT)}
<h2>Your choices</h2><p>In your profile you can change your details, switch each permission off and unlink social accounts. You can also ask for a copy of your data, a correction, or complain about how we used it, as India's Digital Personal Data Protection Act allows.</p>
<p><a href="/delete-account">How to delete your account</a></p>
<h2>Safety</h2><p>Data travels over an encrypted connection. Social account permissions are stored encrypted. No system is perfect, so tell us quickly if you think someone else used your account.</p>
<h2>Contact</h2><p>${contact(supportEmail)} You can also open the app at <a href="${escapeHtml(webAppUrl)}">${escapeHtml(webAppUrl)}</a>.</p>`,
  );
}

export function deleteAccountPage({ supportEmail, webAppUrl }: LegalPageOptions): string {
  return page(
    "Delete your account",
    `<h1>Delete your myTRS account</h1><p>You can do this yourself in the app or here on the web. It cannot be undone. myTRS is published by ${PUBLISHER}.</p>
<h2>Steps</h2><ol><li>Open myTRS on your phone, or use the button below.</li><li>Sign in with your mobile number.</li><li>Open Profile and go to the bottom.</li><li>Tap <b>Delete my account</b> and confirm.</li></ol>
<p><a class="button" href="${escapeHtml(webAppUrl)}">Open myTRS on the web</a></p>
<p lang="te">తెలుగు: యాప్ తెరిచి, మీ నంబర్‌తో సైన్ ఇన్ చేయండి. ప్రొఫైల్‌లో చివర ఉన్న “నా ఖాతాను తొలగించండి” నొక్కి నిర్ధారించండి.</p>
<h2>Removed at once</h2>${list([
      "Your name, mobile number, profile photo, area, role and profile notes.",
      "Your linked Instagram and YouTube permissions, and the banners made for you.",
      "Your location, points, shares, event replies, poll answers and notification address.",
    ])}
<h2>Kept without your name or number</h2>${list(KEPT)}
<p>Safety copies are overwritten within 14 days. Posts already on your own Instagram or YouTube stay there until you remove them.</p>
<h2>Cannot sign in?</h2><p>${contact(supportEmail)} We will check that the number is yours before we delete anything.</p>
<p><a href="/privacy">Privacy policy</a></p>`,
  );
}
