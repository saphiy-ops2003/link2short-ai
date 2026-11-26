import { servePublicFile } from "@/lib/serve-public-file";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string[] }> },
) {
  const { slug } = await context.params;
  return servePublicFile("output", slug, request);
}

export async function HEAD(
  request: Request,
  context: { params: Promise<{ slug: string[] }> },
) {
  const { slug } = await context.params;
  return servePublicFile("output", slug, request);
}
