import { proxyToFirebaseHosting } from "../../_firebaseProxy";

export const onRequest = async (context: { request: Request; env?: { FIREBASE_AUTH_DOMAIN?: string } }): Promise<Response> => {
  return proxyToFirebaseHosting(context.request, context.env);
};
