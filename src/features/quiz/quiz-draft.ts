import type { ApiQuestion, ApiQuestionType, UpsertQuestionRequest } from '@/shared/api';

/**
 * The rules the quiz editor works by, kept out of the screen so they can be
 * tested without rendering anything.
 *
 * They deliberately mirror juanwise-be `content/content.schema.ts`: a save that
 * the backend would reject should be caught here first, and the normalization
 * used for duplicate answers has to be the same on both sides or the admin's
 * uniqueness warning would mean something different from the game's grading.
 *
 * Every question is authored in English and Tagalog. The backend stores the
 * Tagalog version at the top level of the question (it predates English) and
 * the English one under `en`, and requires both on every save. The per-type
 * rules hold for each language on its own — the game shows one language at a
 * time, so each has to be playable by itself.
 */

export const MIN_CHOICES = 2;
export const MAX_CHOICES = 8;
export const MIN_ENUMERATION_POOL = 10;
export const MAX_ACCEPTED_ANSWERS = 20;
export const MAX_ANSWER_LENGTH = 200;

export type Lang = 'en' | 'tl';

/** English first: the editor shows it in the left-hand column. */
export const LANGS: Lang[] = ['en', 'tl'];

export const LANG_LABELS: Record<Lang, string> = { en: 'English', tl: 'Tagalog' };

/** The answer lists whose rows can be marked "same in both languages". */
export type AnswerList = 'choices' | 'acceptedAnswers' | 'answerPool';

/** One language's text and answers, with all three type variants flattened. */
export interface LangDraft {
  question: string;
  hint: string;
  explanation: string;
  /** Longer write-up shown on the game's mini-lessons screen after the activity. */
  miniLesson: string;
  /** multiple-choice. Row i is the same choice in both languages. */
  choices: string[];
  /** identification only — multiple-choice marks a row instead, see `correctChoice`. */
  correctAnswer: string;
  /** enumeration. Row i is the same answer in both languages. */
  answerPool: string[];
  /** identification — alternatives only, never the primary answer again. */
  acceptedAnswers: string[];
}

/**
 * Which answer rows the admin has marked "same answer in English and
 * Tagalog". Editor state only — never sent: on load it is worked out from the
 * stored answers, so a name or date written identically in both languages
 * comes back as one box.
 */
export interface SameAnswers {
  choices: boolean[];
  /** identification's primary answer */
  correctAnswer: boolean;
  acceptedAnswers: boolean[];
  answerPool: boolean[];
}

/** The editor's working copy of a question. */
export interface QuizDraft {
  type: ApiQuestionType;
  /** Picture shown beside the mini-lesson. Shared by both languages. Empty means none. */
  miniLessonImageUrl: string;
  /** enumeration. Shared by both languages, so each pool must be at least this big. */
  requiredAnswers: number;
  /**
   * multiple-choice: the index of the row marked correct, in both languages.
   *
   * A row index rather than the answer's text: the same row holds a different
   * spelling in each language, and blank rows all share the text "", so a text
   * match could not say which row was meant while choices are still being typed.
   */
  correctChoice: number | null;
  en: LangDraft;
  tl: LangDraft;
  same: SameAnswers;
}

/** Trim, collapse repeated internal whitespace, lowercase — as the backend does. */
const normalizeAnswer = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();

const cleaned = (values: string[]) => values.map((v) => v.trim()).filter(Boolean);

const blanks = (count: number) => Array.from({ length: count }, () => '');

const falses = (count: number) => Array.from({ length: count }, () => false);

/** Pads to `length` with blank rows, so both languages show the same rows. */
const pad = (values: string[] | null | undefined, length: number) => {
  const list = values ? [...values] : [];
  return [...list, ...blanks(length - list.length)];
};

/** A row counts as "same" only when both languages hold the same, non-empty text. */
const isSame = (en: string, tl: string) => en.trim() !== '' && en.trim() === tl.trim();

/**
 * The answer fields of a fresh draft. Enumeration starts with the minimum
 * number of pool rows, so the admin can see how many are needed.
 */
const emptyLangAnswers = () => ({
  choices: blanks(MIN_CHOICES),
  correctAnswer: '',
  answerPool: blanks(MIN_ENUMERATION_POOL),
  acceptedAnswers: [] as string[],
});

const emptyAnswerFields = () => ({
  requiredAnswers: 3,
  correctChoice: null,
  same: {
    choices: falses(MIN_CHOICES),
    correctAnswer: false,
    acceptedAnswers: [],
    answerPool: falses(MIN_ENUMERATION_POOL),
  } satisfies SameAnswers,
});

export function toQuizDraft(q: ApiQuestion): QuizDraft {
  // Null on any question stored before English versions existed: the English
  // fields start empty for the admin to fill in, since the save requires them.
  const en = q.en ?? null;

  const choiceRows = Math.max(MIN_CHOICES, q.choices?.length ?? 0, en?.choices?.length ?? 0);
  const poolRows = Math.max(
    MIN_ENUMERATION_POOL,
    q.answerPool?.length ?? 0,
    en?.answerPool?.length ?? 0,
  );
  const acceptedRows = Math.max(q.acceptedAnswers?.length ?? 0, en?.acceptedAnswers?.length ?? 0);

  const tl: LangDraft = {
    question: q.question ?? '',
    hint: q.hint ?? '',
    explanation: q.explanation ?? '',
    // Null on any question stored before mini-lessons existed.
    miniLesson: q.miniLesson ?? '',
    choices: pad(q.choices, choiceRows),
    correctAnswer: q.type === 'identification' ? (q.correctAnswer ?? '') : '',
    answerPool: pad(q.answerPool, poolRows),
    // Null on any question stored before identification existed.
    acceptedAnswers: pad(q.acceptedAnswers, acceptedRows),
  };

  const enDraft: LangDraft = {
    question: en?.question ?? '',
    hint: en?.hint ?? '',
    explanation: en?.explanation ?? '',
    miniLesson: en?.miniLesson ?? '',
    choices: pad(en?.choices, choiceRows),
    correctAnswer: q.type === 'identification' ? (en?.correctAnswer ?? '') : '',
    answerPool: pad(en?.answerPool, poolRows),
    acceptedAnswers: pad(en?.acceptedAnswers, acceptedRows),
  };

  return {
    type: q.type,
    miniLessonImageUrl: q.miniLessonImageUrl ?? '',
    requiredAnswers: q.requiredAnswers ?? 3,
    correctChoice:
      q.type === 'multiple-choice'
        ? markedRow(tl.choices, q.correctAnswer) ?? markedRow(enDraft.choices, en?.correctAnswer)
        : null,
    tl,
    en: enDraft,
    same: {
      choices: tl.choices.map((value, i) => isSame(enDraft.choices[i], value)),
      correctAnswer: isSame(enDraft.correctAnswer, tl.correctAnswer),
      acceptedAnswers: tl.acceptedAnswers.map((value, i) => isSame(enDraft.acceptedAnswers[i], value)),
      answerPool: tl.answerPool.map((value, i) => isSame(enDraft.answerPool[i], value)),
    },
  };
}

/** The row whose text is the stored correct answer, or null when none matches. */
function markedRow(choices: string[], answer: string | null | undefined): number | null {
  const target = answer?.trim();
  if (!target) return null;
  const index = choices.findIndex((c) => c.trim() === target);
  return index === -1 ? null : index;
}

/* ------------------------------------------------------------ editing rows */

/** The row flags of a list, one per row — never shorter than the rows themselves. */
const rowFlags = (draft: QuizDraft, list: AnswerList) =>
  draft.tl[list].map((_, i) => draft.same[list][i] ?? false);

/**
 * Writes one language's text into a row. When the row is marked "same in both
 * languages" there is only one input, and what it holds is both languages'
 * answer, so the write goes to both.
 */
export function setListItem(
  draft: QuizDraft,
  list: AnswerList,
  index: number,
  lang: Lang,
  value: string,
): QuizDraft {
  const write = (l: Lang) =>
    draft.same[list][index] || l === lang
      ? draft[l][list].map((current, i) => (i === index ? value : current))
      : draft[l][list];
  return {
    ...draft,
    en: { ...draft.en, [list]: write('en') },
    tl: { ...draft.tl, [list]: write('tl') },
  };
}

/** Writes identification's primary answer, to both languages when marked "same". */
export function setCorrectAnswer(draft: QuizDraft, lang: Lang, value: string): QuizDraft {
  const both = draft.same.correctAnswer;
  return {
    ...draft,
    en: both || lang === 'en' ? { ...draft.en, correctAnswer: value } : draft.en,
    tl: both || lang === 'tl' ? { ...draft.tl, correctAnswer: value } : draft.tl,
  };
}

/**
 * The text a row keeps when it becomes "same in both languages". English when
 * it has any, as the left-hand column the admin reads first; otherwise
 * whatever Tagalog holds, so ticking the box on a half-filled row never
 * empties it.
 */
const mergedValue = (en: string, tl: string) => (en.trim() ? en : tl);

/**
 * Ticks or unticks a row's "same answer" box. Ticking copies one text into
 * both languages; unticking leaves that text in both, for the admin to change
 * whichever one differs.
 */
export function setSameListItem(
  draft: QuizDraft,
  list: AnswerList,
  index: number,
  same: boolean,
): QuizDraft {
  const flags = rowFlags(draft, list).map((current, i) => (i === index ? same : current));
  if (!same) return { ...draft, same: { ...draft.same, [list]: flags } };

  const value = mergedValue(draft.en[list][index], draft.tl[list][index]);
  const write = (values: string[]) => values.map((current, i) => (i === index ? value : current));
  return {
    ...draft,
    en: { ...draft.en, [list]: write(draft.en[list]) },
    tl: { ...draft.tl, [list]: write(draft.tl[list]) },
    same: { ...draft.same, [list]: flags },
  };
}

/** The "same answer" box for identification's primary answer. */
export function setSameCorrectAnswer(draft: QuizDraft, same: boolean): QuizDraft {
  if (!same) return { ...draft, same: { ...draft.same, correctAnswer: false } };
  const value = mergedValue(draft.en.correctAnswer, draft.tl.correctAnswer);
  return {
    ...draft,
    en: { ...draft.en, correctAnswer: value },
    tl: { ...draft.tl, correctAnswer: value },
    same: { ...draft.same, correctAnswer: true },
  };
}

/** Adds a blank row to both languages. New rows start unticked. */
export function addListRow(draft: QuizDraft, list: AnswerList): QuizDraft {
  return {
    ...draft,
    en: { ...draft.en, [list]: [...draft.en[list], ''] },
    tl: { ...draft.tl, [list]: [...draft.tl[list], ''] },
    same: { ...draft.same, [list]: [...rowFlags(draft, list), false] },
  };
}

/**
 * Removes row `index` from both languages and its "same" box with it, so row i
 * stays the same answer in both languages. Removing a choice above the one
 * marked correct shifts the mark with it; removing the marked one clears it.
 */
export function removeListRow(draft: QuizDraft, list: AnswerList, index: number): QuizDraft {
  const drop = <T,>(values: T[]) => values.filter((_, i) => i !== index);
  let correctChoice = draft.correctChoice;
  if (list === 'choices' && correctChoice !== null) {
    if (correctChoice === index) correctChoice = null;
    else if (correctChoice > index) correctChoice -= 1;
  }
  return {
    ...draft,
    correctChoice,
    en: { ...draft.en, [list]: drop(draft.en[list]) },
    tl: { ...draft.tl, [list]: drop(draft.tl[list]) },
    same: { ...draft.same, [list]: drop(rowFlags(draft, list)) },
  };
}

/* -------------------------------------------------------------- validation */

const inLang = (lang: Lang, message: string) => `${LANG_LABELS[lang]}: ${message}`;

/** One language's per-type rules. `null` when that language could be saved. */
function validateLang(draft: QuizDraft, lang: Lang): string | null {
  const d = draft[lang];
  const fail = (message: string) => inLang(lang, message);

  if (!d.question.trim()) return fail('Write the question.');

  if (draft.type === 'multiple-choice') {
    const choices = cleaned(d.choices);
    if (choices.length < MIN_CHOICES) return fail(`Give at least ${MIN_CHOICES} choices.`);
    if (choices.length > MAX_CHOICES) return fail(`Give at most ${MAX_CHOICES} choices.`);
    if (new Set(choices).size !== choices.length) return fail('Two choices are identical.');
    return null;
  }

  if (draft.type === 'identification') {
    const primary = d.correctAnswer.trim();
    if (!primary) return fail('Write the correct answer.');
    if (primary.length > MAX_ANSWER_LENGTH)
      return fail(`An answer can be at most ${MAX_ANSWER_LENGTH} characters.`);

    const alternatives = cleaned(d.acceptedAnswers);
    if (alternatives.length > MAX_ACCEPTED_ANSWERS)
      return fail(`Give at most ${MAX_ACCEPTED_ANSWERS} other accepted answers.`);
    if (alternatives.some((a) => a.length > MAX_ANSWER_LENGTH))
      return fail(`An accepted answer can be at most ${MAX_ANSWER_LENGTH} characters.`);

    // Capitalization and spacing are ignored when grading, so two answers that
    // differ only by those are the same answer listed twice.
    const normalized = [primary, ...alternatives].map(normalizeAnswer);
    if (new Set(normalized).size !== normalized.length)
      return fail('The same answer is listed twice. Capitalization and extra spaces are ignored.');
    return null;
  }

  // `requiredAnswers` is shared, so each language's pool must be able to supply
  // it — otherwise the game could ask an English player for more answers than
  // English has.
  const pool = cleaned(d.answerPool);
  if (pool.length < MIN_ENUMERATION_POOL)
    return fail(`Enumeration needs an answer pool of at least ${MIN_ENUMERATION_POOL} entries.`);
  if (draft.requiredAnswers > pool.length)
    return fail('Required answers cannot exceed the size of the answer pool.');
  return null;
}

const choiceLetter = (index: number) => String.fromCharCode(65 + index);

/**
 * Mirrors juanwise-be `content.schema.ts` so a save is not spent on a 422.
 * Every message names the language it is about, since the two columns look
 * alike and "Write the correct answer" alone would not say which one is empty.
 */
export function validateQuizDraft(draft: QuizDraft): string | null {
  // The mini-lesson is optional, but all-or-nothing: an English player shown
  // the Tagalog fallback mid-lesson would be worse than no lesson. Same rule as
  // the app's admin editor.
  if (!!draft.en.miniLesson.trim() !== !!draft.tl.miniLesson.trim())
    return 'Write the mini-lesson in both English and Tagalog, or leave both empty.';

  if (draft.type === 'enumeration' && draft.requiredAnswers < 1)
    return 'Required answers must be at least 1.';

  for (const lang of LANGS) {
    const problem = validateLang(draft, lang);
    if (problem) return problem;
  }

  if (draft.type === 'multiple-choice') {
    // Row i is the same choice in both languages, so a row written in only one
    // would give the two versions a different set of choices.
    for (let i = 0; i < draft.tl.choices.length; i++) {
      const hasEn = !!draft.en.choices[i]?.trim();
      const hasTl = !!draft.tl.choices[i]?.trim();
      if (hasEn !== hasTl) {
        const missing: Lang = hasEn ? 'tl' : 'en';
        return inLang(missing, `Choice ${choiceLetter(i)} is empty, but it is filled in the other language.`);
      }
    }
    if (draft.correctChoice === null || !draft.tl.choices[draft.correctChoice]?.trim())
      return 'Mark which choice is the correct answer.';
  }

  return null;
}

/* ----------------------------------------------------------------- request */

/** The text both languages send, whatever the type. */
const commonText = (d: LangDraft) => ({
  question: d.question.trim(),
  hint: d.hint.trim() || null,
  explanation: d.explanation.trim() || null,
  miniLesson: d.miniLesson.trim() || null,
});

/** The marked row's text in one language — exactly one of that language's choices. */
const markedChoice = (draft: QuizDraft, lang: Lang) =>
  draft.correctChoice === null ? '' : (draft[lang].choices[draft.correctChoice] ?? '').trim();

/**
 * Sends only the answer fields the chosen type owns: Tagalog at the top level,
 * English under `en`.
 */
export function toQuestionRequest(draft: QuizDraft): UpsertQuestionRequest {
  const common = {
    ...commonText(draft.tl),
    // Shared by all three types and both languages: it illustrates the
    // mini-lesson, so it is not answer data and the backend keeps one picture.
    miniLessonImageUrl: draft.miniLessonImageUrl.trim() || null,
  };

  if (draft.type === 'enumeration') {
    return {
      ...common,
      type: 'enumeration',
      answerPool: cleaned(draft.tl.answerPool),
      requiredAnswers: draft.requiredAnswers,
      en: { ...commonText(draft.en), answerPool: cleaned(draft.en.answerPool) },
    };
  }

  if (draft.type === 'identification') {
    return {
      ...common,
      type: 'identification',
      correctAnswer: draft.tl.correctAnswer.trim(),
      // Empty rows stay visible while editing but are never sent — the backend
      // rejects a blank alternative.
      acceptedAnswers: cleaned(draft.tl.acceptedAnswers),
      en: {
        ...commonText(draft.en),
        correctAnswer: draft.en.correctAnswer.trim(),
        acceptedAnswers: cleaned(draft.en.acceptedAnswers),
      },
    };
  }

  return {
    ...common,
    type: 'multiple-choice',
    choices: cleaned(draft.tl.choices),
    correctAnswer: markedChoice(draft, 'tl'),
    en: {
      ...commonText(draft.en),
      choices: cleaned(draft.en.choices),
      correctAnswer: markedChoice(draft, 'en'),
    },
  };
}

/* ------------------------------------------------------------- type change */

/**
 * Whether the answer section holds anything a type change would destroy.
 *
 * Only the fields the current type owns are inspected, so leftovers from a
 * previous type never trigger a warning, and the blank rows the editor shows as
 * placeholders do not count as content. Either language's answers count.
 */
export function hasAnswerContent(draft: QuizDraft): boolean {
  return LANGS.some((lang) => {
    const d = draft[lang];
    if (draft.type === 'multiple-choice') return cleaned(d.choices).length > 0;
    if (draft.type === 'identification')
      return d.correctAnswer.trim() !== '' || cleaned(d.acceptedAnswers).length > 0;
    return cleaned(d.answerPool).length > 0;
  });
}

/**
 * Changes the type, keeping Question, Hint, Explanation and the mini-lesson
 * (text and picture) in both languages and resetting every answer field.
 *
 * All of them are reset, not just the ones the old type owned — a leftover
 * multiple-choice row could otherwise resurface if the admin switched back, and
 * a stale "same answer" box would apply to a row it was never ticked for.
 */
export function switchQuestionType(draft: QuizDraft, nextType: ApiQuestionType): QuizDraft {
  const keepText = (d: LangDraft): LangDraft => ({
    ...emptyLangAnswers(),
    question: d.question,
    hint: d.hint,
    explanation: d.explanation,
    miniLesson: d.miniLesson,
  });
  return {
    ...emptyAnswerFields(),
    type: nextType,
    miniLessonImageUrl: draft.miniLessonImageUrl,
    en: keepText(draft.en),
    tl: keepText(draft.tl),
  };
}
