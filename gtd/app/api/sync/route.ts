import { handler, readJson } from "@/lib/api";
import { sync, syncRequest } from "@/lib/sync";

export const POST = handler(async (request) => Response.json(await sync(syncRequest.parse(await readJson(request)))));
