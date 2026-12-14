import type { Scene } from '../registry';

function rise(name: string, children: string): Scene {
  return {
    name,
    track: `[data-scene="${name}"]`,
    start: 'clamp(top 82%)',
    once: true,
    rest: 1,
    build(tl, root) {
      const targets = root.querySelectorAll(children);
      if (targets.length === 0) {
        throw new Error(`scene ${name} has nothing matching ${children}`);
      }
      tl.fromTo(
        targets,
        { y: 46, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.8, ease: 'power3.out', stagger: 0.12 },
        0,
      );
    },
  };
}

export const riseBand = rise('rise-band', '[data-rise]');
export const riseIntro = rise('rise-intro', '[data-rise]');
export const riseLead = rise('rise-lead', '[data-rise]');
export const riseContact = rise('rise-contact', '[data-rise]');
