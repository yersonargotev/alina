import { auth } from "@pan-de-yuca/auth";
import { defineEventHandler, toWebRequest } from "h3";

export default defineEventHandler((event) => {
  const request = toWebRequest(event);
  return auth.handler(request);
});
