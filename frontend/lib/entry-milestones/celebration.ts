export const ENTRY_MILESTONES = [1, 10, 50, 100, 250, 500, 1000] as const;
export type EntryMilestone = typeof ENTRY_MILESTONES[number];

type EntryTheme = {
  scene: 'print' | 'film' | 'sheet' | 'bundle' | 'drawer' | 'shelf' | 'stars';
  ground: string;
  light: string;
  ink: string;
  action: string;
  onAction: string;
  object: string;
  accent: string;
  paper: string;
  dark?: boolean;
  copy: readonly [string, string, string, string, string];
};

export const ENTRY_THEMES: Record<EntryMilestone, EntryTheme> = {
  1: {
    scene: 'print', ground: '#F4D0B5', light: '#FFF3DF', ink: '#4D2C21', action: '#85432F',
    object: '#BA6549', accent: '#CC8655', paper: '#FFF2DC', onAction: '#FFFAF2',
    copy: [
      'Page one had a good run being blank.',
      'So much for an empty diary.',
      'You’ve given page two something to follow.',
      'Future you has an opening scene.',
      'The first entry gets the good seat up front.',
    ],
  },
  10: {
    scene: 'film', ground: '#B9DED1', light: '#EAF9E7', ink: '#193E37', action: '#245747',
    object: '#2D5C4E', accent: '#4F927A', paper: '#E6E9C7', onAction: '#FFFAF2',
    copy: [
      'Ten little reasons to flip back a few pages.',
      'If these were loose pages, you’d reach for a paper clip.',
      'The blank pages looked away for a minute and you made it to ten.',
      'That’s enough for a very short “previously on.”',
      'Double digits. The notebook is trying to play it cool.',
    ],
  },
  50: {
    scene: 'sheet', ground: '#C4D2F7', light: '#EDF3FF', ink: '#28365C', action: '#344989',
    object: '#475BA4', accent: '#546DBA', paper: '#FFEFDB', onAction: '#FFFAF2',
    copy: [
      'A single bookmark is starting to feel underqualified.',
      'This is where “a few pages back” gets a bit specific.',
      'The table of contents would like a word.',
      'Fifty entries would make a pretty satisfying thump on a desk.',
      'The tiny sticky tabs have been waiting for this.',
    ],
  },
  100: {
    scene: 'bundle', ground: '#EFC1CC', light: '#FFF0E7', ink: '#592C3E', action: '#88344F',
    object: '#A63D5B', accent: '#CC7486', paper: '#FFF0D0', onAction: '#FFFAF2',
    copy: [
      'Three digits. The margins are taking it well.',
      'A hundred entries calls for the good ribbon.',
      'Somewhere around here, the notebook became a volume.',
      'One hundred is a nice round number for such an untidy thing as a life.',
      'A light read, if you’ve got the whole afternoon.',
    ],
  },
  250: {
    scene: 'drawer', ground: '#D7D8AD', light: '#F8F3D6', ink: '#383919', action: '#565B2B',
    object: '#767A3B', accent: '#9A873B', paper: '#FCF0CC', onAction: '#FFFAF2',
    copy: [
      'The archive has reached “let me find it” size.',
      'The tab marked “Misc.” has filed for more space.',
      'Good thing the dividers came in a pack.',
      'You could file these under “glad I kept that.”',
      'A quarter of a thousand. Sounds bigger when you say it that way.',
    ],
  },
  500: {
    scene: 'shelf', ground: '#D7C6EB', light: '#F5E8FF', ink: '#42294F', action: '#60417F',
    object: '#694877', accent: '#9E6CB2', paper: '#FFF0CB', onAction: '#FFFAF2',
    copy: [
      'That’s a lot of “before I forget.”',
      'You could lose an afternoon to those shelves.',
      'The imaginary bookends are doing real work now.',
      'By now, “Volume One” feels like excellent foresight.',
      'A personal library with excellent opening hours.',
    ],
  },
  1000: {
    scene: 'stars', ground: '#171E3C', light: '#36426D', ink: '#FFF1D6', action: '#F3D5A1',
    object: '#7287CD', accent: '#F1CB86', paper: '#FFF1D6', onAction: '#302744', dark: true,
    copy: [
      'So that’s where all the little things went.',
      'A thousand times you thought, “I’ll keep this.”',
      'Page one looks like a very small star from here.',
      'A thousand doors back into your own life.',
      'That comma is doing a lot of quiet work up there.',
    ],
  },
};

export function nextEntryMilestone(entryCount: number, acknowledged: number): EntryMilestone | undefined {
  return ENTRY_MILESTONES.find(count => count > acknowledged && count <= entryCount);
}

export function pickEntryMilestoneCopy(count: EntryMilestone, random = Math.random): string {
  const { copy } = ENTRY_THEMES[count];
  return copy[Math.floor(random() * copy.length)];
}
