interface PagesServiceEnv {
  API: {
    fetch(request: Request): Promise<Response>;
  };
}

interface PagesFunctionContext {
  request: Request;
  env: PagesServiceEnv;
}

export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  return context.env.API.fetch(context.request);
}
