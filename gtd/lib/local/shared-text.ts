// Text shared to the app from another one (a page, a message) as an inbox item: a short title,
// and everything else in the notes, where links are clickable.

const MAX_TITLE = 120;

export function taskFromShared({ text, subject }: { text: string; subject?: string | null }) {
  const body = text.trim();
  const withoutLinks = body.replace(/https?:\/\/\S+/g, " ").trim();
  const firstLine = (subject?.trim() || withoutLinks).split("\n")[0].replace(/\s+/g, " ").trim();
  const host = /https?:\/\/(?:www\.)?([^/\s?#]+)/.exec(body)?.[1];
  const full = firstLine || (host ? `קישור מ־${host}` : "");
  if (!full) return null;
  const title = full.length > MAX_TITLE ? `${full.slice(0, MAX_TITLE - 1).trimEnd()}…` : full;
  return { title, notes: body && body !== title ? body : null };
}
