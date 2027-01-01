/** The social app whose built-in browser this is, or null for a real browser.
 *  Google refuses to sign anyone in from inside one ("disallowed_useragent"). */
export function socialApp(ua: string): string | null {
  if (/Instagram/i.test(ua)) return "Instagram";
  if (/musical_ly|BytedanceWebview|TikTok|trill_/i.test(ua)) return "TikTok";
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return "Facebook";
  if (/Snapchat/i.test(ua)) return "Snapchat";
  if (/LinkedInApp/i.test(ua)) return "LinkedIn";
  if (/Pinterest\//i.test(ua)) return "Pinterest";
  return null;
}
