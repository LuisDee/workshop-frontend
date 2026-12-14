/** @type {import('../../lib/fault-registry.mjs').PlaywrightFault} */
const fault = {
  kind: 'playwright',
  name: 'e2e: buy link hidden until the video loads',
  changes: [
    {
      file: 'src/pages/index.astro',
      edit: {
        from: "import Contact from '../components/Contact.astro';",
        to: "import Contact from '../components/Contact.astro';\nimport clip from '../../tests/fixtures/tiny.mp4?no-inline';",
      },
    },
    {
      file: 'src/pages/index.astro',
      edit: {
        from: '  <Contact />',
        to: "  <Contact />\n  <style is:global>\n    .js:not(.video-ready) [data-testid='buy-link'] { visibility: hidden; }\n  </style>\n  <video id=\"hero-video\" src={clip} muted playsinline preload=\"auto\"></video>\n  <script>\n    document.documentElement.classList.add('js');\n    const video = document.getElementById('hero-video');\n    video.addEventListener('loadeddata', () => {\n      document.documentElement.classList.add('video-ready');\n    });\n    if (video.readyState >= 2) document.documentElement.classList.add('video-ready');\n  </script>",
      },
    },
  ],
  spec: 'tests/e2e/failure-drills.spec.ts',
  project: 'offline-desktop',
  grep: 'video blocked',
  fails: ['video blocked: the buy link, the content and the scroll survive'],
};

export default fault;
