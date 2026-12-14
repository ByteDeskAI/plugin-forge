import type { Story } from './story';

export const product = {
  "name": "Plugin Forge",
  "logo": "/identity/logo.svg",
  "harness": "Codex",
  "headline": [
    "Start a plugin.",
    "Ship it with a site."
  ],
  "intro": "Create a plugin for multiple harnesses, build its documentation and check the release workflow before you publish.",
  "primary": {
    "label": "Install Plugin Forge",
    "href": "#install"
  },
  "secondary": {
    "label": "Read docs",
    "href": "/docs"
  }
} as const;

export const stories = [
  {
    "key": "a",
    "index": 0,
    "title": "A shower of plugs",
    "summary": "Forge creates a weather plugin for three harnesses with a local site and starter docs.",
    "cues": [
      {
        "at": 0,
        "speaker": "Claude",
        "text": "Let’s scaffold a weather plugin."
      },
      {
        "at": 2.4,
        "speaker": "Forge",
        "text": "Starter files for three coding tools."
      },
      {
        "at": 5.4,
        "speaker": "Codex",
        "text": "The guide is ready. So is my umbrella."
      },
      {
        "at": 9.7,
        "speaker": "Claude",
        "text": "70 files, including the local site."
      },
      {
        "at": 12.2,
        "speaker": "Codex",
        "text": "Forecast was right. Heavy plugs."
      }
    ],
    "dialogue": [
      "Create a weather plugin for all three harnesses.",
      "The starter files for Claude, Codex and Antigravity are ready.",
      "Does it include a website and documentation?",
      "Yes. The 70 files include a local site, starter docs and a weather skill."
    ]
  },
  {
    "key": "b",
    "index": 1,
    "title": "Keep the good parts",
    "summary": "Codex previews Forge adoption for a weather plugin and checks that the plan leaves a custom guide alone.",
    "cues": [
      {
        "at": 0,
        "speaker": "Codex",
        "text": "I wrote the weather guide by hand."
      },
      {
        "at": 2.1,
        "speaker": "Forge",
        "text": "Let’s preview adoption before writing files."
      },
      {
        "at": 4.8,
        "speaker": "Codex",
        "text": "Will my guide change?"
      },
      {
        "at": 7.8,
        "speaker": "Codex",
        "text": "Only four files under .forge. The guide stays."
      },
      {
        "at": 10.1,
        "speaker": "Pi",
        "text": "Even my tiny chart survived!"
      }
    ],
    "dialogue": [
      "Can we adopt this weather plugin without losing our guide?",
      "Yes. The plan only adds four Forge files.",
      "Show me exactly what would change.",
      "Only the manifest, baseline, policy and migration files. Your guide stays intact."
    ]
  },
  {
    "key": "c",
    "index": 2,
    "title": "A crate out of date",
    "summary": "Claude bumps the weather plugin and site to 0.1.1 locally and leaves publishing for later.",
    "cues": [
      {
        "at": 0,
        "speaker": "Claude",
        "text": "Can we prep a patch for weather?"
      },
      {
        "at": 2.2,
        "speaker": "Forge",
        "text": "Plugin and site are both at 0.1.0."
      },
      {
        "at": 5,
        "speaker": "Claude",
        "text": "Bump both to 0.1.1. Keep it local."
      },
      {
        "at": 8.7,
        "speaker": "Forge",
        "text": "Seven files updated. Nothing published."
      },
      {
        "at": 11.7,
        "speaker": "Claude",
        "text": "Versions match. Now where’s the boat?"
      }
    ],
    "dialogue": [
      "Bump our weather plugin to the next patch. Keep it local.",
      "I updated seven local files from 0.1.0 to 0.1.1.",
      "Does the website match all three plugin manifests?",
      "All four list 0.1.1. Nothing has been published."
    ]
  }
] as const satisfies readonly [Story, Story, Story];
