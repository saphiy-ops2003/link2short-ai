import { servePublicFile } from "@/lib/serve-public-file";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string[] }> },
) {
  const { slug } = await context.params;
  return servePublicFile("temp", slug, request);
}

export async function HEAD(
  request: Request,
  context: { params: Promise<{ slug: string[] }> },
) {
  const { slug } = await context.params;
  return servePublicFile("temp", slug, request);
}
