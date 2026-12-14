import type { Story } from './story';

export const product = {
  "name": "Modsmith",
  "logo": "/identity/logo.svg",
  "harness": "Codex",
  "headline": [
    "Build a mod",
    "for Claude Code."
  ],
  "intro": "Find a working example, check the current API and validate your mod against the version of Claude Code you have installed.",
  "primary": {
    "label": "Install Modsmith",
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
    "title": "A toast at work",
    "summary": "Claude builds a /build-toast command and checks the mod while breakfast keeps interrupting.",
    "cues": [
      {
        "at": 0,
        "speaker": "Claude",
        "text": "I ordered a toast notification."
      },
      {
        "at": 2.3,
        "speaker": "Pi",
        "text": "Make /build-toast say “Build passed”."
      },
      {
        "at": 5,
        "speaker": "Claude",
        "text": "I’ll scaffold the mod and add a toast."
      },
      {
        "at": 9.7,
        "speaker": "Pi",
        "text": "Validation and the starter test passed."
      },
      {
        "at": 12,
        "speaker": "Claude",
        "text": "Why is there butter on my monitor?"
      }
    ],
    "dialogue": [
      "Build a Claude Code mod that shows a “Build passed” notification.",
      "I added a toast to the new build-toast command.",
      "Can you validate it and run its test?",
      "Validation passed and the command passed its test."
    ]
  },
  {
    "key": "b",
    "index": 1,
    "title": "A size too big",
    "summary": "Modsmith looks up the pane API and Claude fixes the argument that opens the clock.",
    "cues": [
      {
        "at": 0,
        "speaker": "Claude",
        "text": "My clock pane won’t open."
      },
      {
        "at": 2.1,
        "speaker": "Pi",
        "text": "Look up the argument for $.ui.open."
      },
      {
        "at": 4.2,
        "speaker": "Modsmith",
        "text": "It takes a pane object. You passed a string."
      },
      {
        "at": 7,
        "speaker": "Claude",
        "text": "I’ll give it an ID and a title."
      },
      {
        "at": 10.4,
        "speaker": "Claude",
        "text": "It fits! Put the mallet away."
      }
    ],
    "dialogue": [
      "Why won’t this mod open my clock pane?",
      "It passes a name where the API expects an object describing the pane.",
      "Can you fix the call and show me the change?",
      "I replaced the name with an object that gives the pane its ID and title."
    ]
  },
  {
    "key": "c",
    "index": 2,
    "title": "The lending library",
    "summary": "Claude finds a real theme API example in the community index and checks its source and license.",
    "cues": [
      {
        "at": 0,
        "speaker": "Claude",
        "text": "Who uses $.theme.set in a working mod?"
      },
      {
        "at": 3,
        "speaker": "Modsmith",
        "text": "One match in the index. It’s claude-code-mods."
      },
      {
        "at": 6,
        "speaker": "Claude",
        "text": "Found hamzafer’s example on GitHub."
      },
      {
        "at": 9,
        "speaker": "Pi",
        "text": "It’s MIT. Keep the credit."
      },
      {
        "at": 12,
        "speaker": "Claude",
        "text": "Attribution always gets a front seat."
      }
    ],
    "dialogue": [
      "Which community mod shows how to change a theme?",
      "I found a working example in hamzafer’s claude-code-mods.",
      "What revision should I read, and what license does it use?",
      "Look at commit 22f830d. The project uses the MIT license."
    ]
  }
] as const satisfies readonly [Story, Story, Story];
