import type { APIRoute } from 'astro';
import { open, submit } from '../core';
import { payFormSchema, sameOriginPath, tierSchema } from '../parse';
import { renderScreen } from '../render';
import { findWorld, html, pathOf, redirect } from '../shell';

export const prerender = false;

const badPath = () => html('<h1>Unknown checkout path</h1>', 400);

export const GET: APIRoute = async (context) => {
  const path = pathOf(context);
  if (path === undefined) return badPath();
  const found = await findWorld(context, context.params.slug);
  if (!found.found) return found.response;
  const { world } = found;
  const back = sameOriginPath(
    context.request.headers.get('referer'),
    context.url.origin,
  );
  const screen = open(
    world,
    path,
    tierSchema.parse(context.url.searchParams.get('tier') ?? undefined),
  );
  return screen.kind === 'redirect'
    ? redirect(screen.url)
    : html(renderScreen(screen, back));
};

export const POST: APIRoute = async (context) => {
  const path = pathOf(context);
  if (path === undefined) return badPath();
  const form = payFormSchema.safeParse(
    Object.fromEntries(await context.request.formData()),
  );
  if (!form.success) return html('<h1>Bad form</h1>', 400);
  const found = await findWorld(context, context.params.slug);
  if (!found.found) return found.response;
  const { world } = found;
  const screen = submit(world, form.data.session, path);
  return screen.kind === 'redirect'
    ? redirect(screen.url)
    : html(
        renderScreen(
          screen,
          sameOriginPath(form.data.back, context.url.origin),
        ),
      );
};
