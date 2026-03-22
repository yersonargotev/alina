import { auth } from "@alina/auth";

export const handleAuthRequest = (request: Request) => {
  return auth.handler(request);
};
