const PALETTES = [
  ['#b65640', '#d7795e', '#77332a', '#edc68b', '#f8dfcf', '#fff6ea', '#39221e', '#863e30', '#fffaf5'],
  ['#326452', '#659580', '#1c4539', '#d5c48f', '#dce9da', '#f8fff0', '#1c392e', '#2a5946', '#fff9e9'],
  ['#315bb6', '#5c82ce', '#213776', '#e8c975', '#dbe6fe', '#f3fbff', '#172853', '#2649a0', '#fffaff'],
  ['#d59c31', '#f2c363', '#83531b', '#faf0be', '#f8edcb', '#fffbea', '#442e1a', '#775119', '#fffaf0'],
  ['#25898a', '#70b9ae', '#1d5359', '#d5ead4', '#d8efea', '#f1fffa', '#12383c', '#236268', '#f9fffc'],
  ['#a83758', '#d57386', '#73243d', '#f2c5ad', '#f4dbe2', '#fff4f5', '#491f31', '#882843', '#fff8fa'],
  ['#7650ab', '#a282d5', '#43286c', '#e9c7f6', '#ede1f9', '#fff4ff', '#36214d', '#603695', '#fdf7ff'],
  ['#344d76', '#5c769d', '#1f2a48', '#e7bd7a', '#242b42', '#46547a', '#ffefdc', '#edcb9d', '#2a2532'],
  ['#775341', '#a58264', '#422b25', '#e0c399', '#eee2d3', '#fff7e9', '#3a241b', '#654437', '#fffbf3'],
  ['#c57d96', '#edb5c3', '#824b69', '#ffe4c4', '#fbe5ef', '#fff7fb', '#45253b', '#8b4665', '#fff8fc'],
  ['#727b43', '#a4a866', '#454d2c', '#e8d398', '#e9ead9', '#fcf9e7', '#2f341d', '#56602d', '#fffbe7'],
  ['#5e7590', '#90a9c2', '#3b4d66', '#dec9ac', '#e1ebf2', '#f7fcff', '#28394d', '#425d77', '#f7fcff'],
] as const;

const BINDINGS = ['starter', 'cloth', 'spiral', 'wrap', 'library', 'field', 'stitched', 'atlas', 'scrap', 'archive'] as const;

const COPY_BY_LEVEL = [
  [],
  ['Apparently, one little notebook was optimistic.', 'Well, that escalated to hardcover.', 'Your diary outgrew its starter jacket.', 'A bigger book for the little things.'],
  ['Your field notes are starting to look like a field guide.', 'The rabbit holes needed a bigger notebook.', 'A few detours later, here we are.', 'For all the times you thought, “Let’s see where this goes.”'],
  ['You’ve left quite a trail of pages.', 'The diary kept track of the turns.', 'Glad you saved the part where you changed course.', 'A bigger binding for the long way around.'],
  ['This diary is becoming its own piece of luggage.', 'Your entries have been packing heavy.', 'A bigger book for everything you brought back.', 'Your diary might need a luggage tag.'],
  ['Quite the paper trail you’ve left.', 'Your diary has receipts for the scenic route.', 'The pages took the route you made.', 'You’ve made it far enough to need a sturdier spine.'],
  ['You could chart a course by the dog-eared pages.', 'Your diary is developing a sense of direction.', 'All those turns look different from here.', 'The diary remembers how you got here.'],
  ['You’ve got a whole volume of figuring it out.', 'The firsts have started piling up.', 'Your diary needed more room for “I tried something.”', 'For the days that started something.'],
  ['Apparently, paper makes a decent compass.', 'A few pages ago feels like a different place.', 'You can get back to a lot of places from here.', 'Some days are easier to find with a bookmark.'],
  ['That’s quite a view from the top shelf.', 'Your biggest diary still has blank pages.', 'That’s a lot of life between two covers.', 'Horizon looks good in hardcover.'],
] as const;

const SHARED_COPY = [
  'Somebody get this diary a bookend.',
  'Please make room on the imaginary bookshelf.',
  'The pages made a strong case for a bigger cover.',
  'All that living called for a bigger book.',
  'Even the margins wanted more room.',
  'Your diary sized up. The entries came with it.',
  'Turns out your life has a lot of footnotes.',
  'A new cover for the days you kept.',
];

function hash(value: string): number {
  let seed = 2166136261;
  for (let i = 0; i < value.length; i++) seed = Math.imul(seed ^ value.charCodeAt(i), 16777619);
  return seed >>> 0;
}

export function diaryForMilestone(userId: string, level: number) {
  // Sort once by account-specific scores so all promotions use distinct palettes.
  const order = PALETTES.map((_, index) => index).sort((a, b) => hash(`${userId}:cover:${a}`) - hash(`${userId}:cover:${b}`));
  const [cover, highlight, spine, trim, paper, glow, ink, button, onButton] = level === 0
    ? ['#BD987C', '#E1BFA5', '#8F6850', '#D9B996', '#F4E4D7', '#FFF6EA', '#39221E', '#784C39', '#FFFAF5']
    : PALETTES[order[level - 1]];
  return {
    binding: BINDINGS[level],
    // Proportional to the art stage, so the starter and new diary stay comparable on every device.
    width: level === 0 ? 0.34 : 0.49 + (level - 1) * 0.018,
    height: level === 0 ? 0.46 : 0.65 + (level - 1) * 0.024,
    palette: { cover, highlight, spine, trim, paper, glow, ink, button, onButton, dark: paper === '#242b42' },
  };
}

export type MilestoneDiary = ReturnType<typeof diaryForMilestone>;

export function pickMilestoneCopy(level: number, random = Math.random): string {
  const specific = COPY_BY_LEVEL[level];
  const pool = specific?.length && random() < 2 / 3 ? specific : SHARED_COPY;
  return pool[Math.floor(random() * pool.length)];
}
