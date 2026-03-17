import { auth } from "@pan-de-yuca/auth";

export const handleAuthRequest = (request: Request) => {
  return auth.handler(request);
};
