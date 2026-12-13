import { auth } from "@alina/auth";

export const handleAuthRequest = (request: Request) => auth.handler(request);
