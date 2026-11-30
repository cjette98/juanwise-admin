import { describe, expect, it } from 'vitest';
import type { ApiQuestion, ApiQuestionEn } from '@/shared/api';
import {
  MIN_ENUMERATION_POOL,
  addListRow,
  hasAnswerContent,
  removeListRow,
  setCorrectAnswer,
  setListItem,
  setSameCorrectAnswer,
  setSameListItem,
  switchQuestionType,
  toQuizDraft,
  toQuestionRequest,
  validateQuizDraft,
  type LangDraft,
  type QuizDraft,
  type SameAnswers,
} from './quiz-draft';

const lang = (over: Partial<LangDraft> = {}): LangDraft => ({
  question: '',
  hint: '',
  explanation: '',
  miniLesson: '',
  choices: ['', ''],
  correctAnswer: '',
  answerPool: [],
  acceptedAnswers: [],
  ...over,
});

type DraftOverrides = Partial<Omit<QuizDraft, 'en' | 'tl' | 'same'>> & {
  en?: Partial<LangDraft>;
  tl?: Partial<LangDraft>;
  same?: Partial<SameAnswers>;
};

const draft = (over: DraftOverrides = {}): QuizDraft => ({
  type: 'multiple-choice',
  miniLessonImageUrl: '',
  requiredAnswers: 3,
  correctChoice: null,
  ...over,
  en: lang({ question: 'Who founded the Katipunan?', ...over.en }),
  tl: lang({ question: 'Sino ang nagtatag ng Katipunan?', ...over.tl }),
  same: { choices: [], correctAnswer: false, acceptedAnswers: [], answerPool: [], ...over.same },
});

const multipleChoiceDraft = draft({
  correctChoice: 0,
  en: {
    hint: 'Founded in 1892.',
    explanation: 'Bonifacio founded it.',
    choices: ['Andrés Bonifacio', 'José Rizal'],
  },
  tl: {
    hint: 'Itinatag noong 1892.',
    explanation: 'Si Bonifacio ang nagtatag.',
    choices: ['Andrés Bonifacio', 'José Rizal'],
  },
});

const identificationDraft = draft({
  type: 'identification',
  en: { correctAnswer: 'Andrés Bonifacio', acceptedAnswers: ['Andres Bonifacio', 'Bonifacio'] },
  tl: { correctAnswer: 'Andrés Bonifacio', acceptedAnswers: ['Andres Bonifacio', 'Bonifacio'] },
});

const pool = (prefix: string, size = 10) => Array.from({ length: size }, (_, i) => `${prefix} ${i}`);

const enumerationDraft = draft({
  type: 'enumeration',
  requiredAnswers: 3,
  en: { answerPool: pool('Answer') },
  tl: { answerPool: pool('Sagot') },
});

describe('toQuestionRequest', () => {
  it('sends Tagalog at the top level and English under `en` for identification', () => {
    expect(toQuestionRequest(identificationDraft)).toEqual({
      type: 'identification',
      question: 'Sino ang nagtatag ng Katipunan?',
      hint: null,
      explanation: null,
      miniLesson: null,
      miniLessonImageUrl: null,
      correctAnswer: 'Andrés Bonifacio',
      acceptedAnswers: ['Andres Bonifacio', 'Bonifacio'],
      en: {
        question: 'Who founded the Katipunan?',
        hint: null,
        explanation: null,
        miniLesson: null,
        correctAnswer: 'Andrés Bonifacio',
        acceptedAnswers: ['Andres Bonifacio', 'Bonifacio'],
      },
    });
  });

  it('drops blank alternatives left behind while editing, in both languages', () => {
    const request = toQuestionRequest(
      draft({
        type: 'identification',
        en: { correctAnswer: 'A', acceptedAnswers: ['', 'C'] },
        tl: { correctAnswer: 'A', acceptedAnswers: ['  ', 'B'] },
      }),
    );
    expect(request).toMatchObject({ acceptedAnswers: ['B'], en: { acceptedAnswers: ['C'] } });
  });

  it('sends the marked row as each language’s correct answer', () => {
    const request = toQuestionRequest(
      draft({
        correctChoice: 1,
        en: { choices: ['Red', 'Blue'] },
        tl: { choices: ['Pula', 'Asul'] },
      }),
    );
    expect(request).toMatchObject({
      type: 'multiple-choice',
      choices: ['Pula', 'Asul'],
      correctAnswer: 'Asul',
      en: { choices: ['Red', 'Blue'], correctAnswer: 'Blue' },
    });
  });

  it('serializes only multiple-choice answer fields', () => {
    expect(toQuestionRequest(multipleChoiceDraft)).toEqual({
      type: 'multiple-choice',
      question: 'Sino ang nagtatag ng Katipunan?',
      hint: 'Itinatag noong 1892.',
      explanation: 'Si Bonifacio ang nagtatag.',
      miniLesson: null,
      miniLessonImageUrl: null,
      choices: ['Andrés Bonifacio', 'José Rizal'],
      correctAnswer: 'Andrés Bonifacio',
      en: {
        question: 'Who founded the Katipunan?',
        hint: 'Founded in 1892.',
        explanation: 'Bonifacio founded it.',
        miniLesson: null,
        choices: ['Andrés Bonifacio', 'José Rizal'],
        correctAnswer: 'Andrés Bonifacio',
      },
    });
  });

  it('serializes only enumeration answer fields, with one shared required count', () => {
    expect(toQuestionRequest(enumerationDraft)).toEqual({
      type: 'enumeration',
      question: 'Sino ang nagtatag ng Katipunan?',
      hint: null,
      explanation: null,
      miniLesson: null,
      miniLessonImageUrl: null,
      answerPool: pool('Sagot'),
      requiredAnswers: 3,
      en: {
        question: 'Who founded the Katipunan?',
        hint: null,
        explanation: null,
        miniLesson: null,
        answerPool: pool('Answer'),
      },
    });
  });
});

describe('validateQuizDraft', () => {
  it('accepts identification with and without alternatives', () => {
    expect(validateQuizDraft(identificationDraft)).toBeNull();
    expect(
      validateQuizDraft(
        draft({ type: 'identification', en: { correctAnswer: 'A' }, tl: { correctAnswer: 'A' } }),
      ),
    ).toBeNull();
  });

  it('names the language whose primary answer is empty', () => {
    expect(
      validateQuizDraft(
        draft({ type: 'identification', en: { correctAnswer: 'A' }, tl: { correctAnswer: '  ' } }),
      ),
    ).toBe('Tagalog: Write the correct answer.');
    expect(
      validateQuizDraft(
        draft({ type: 'identification', en: { correctAnswer: '' }, tl: { correctAnswer: 'A' } }),
      ),
    ).toBe('English: Write the correct answer.');
  });

  it('requires the question in both languages', () => {
    expect(validateQuizDraft({ ...multipleChoiceDraft, en: { ...multipleChoiceDraft.en, question: ' ' } })).toBe(
      'English: Write the question.',
    );
    expect(validateQuizDraft({ ...multipleChoiceDraft, tl: { ...multipleChoiceDraft.tl, question: '' } })).toBe(
      'Tagalog: Write the question.',
    );
  });

  it('checks identification uniqueness within each language, not across them', () => {
    expect(
      validateQuizDraft(
        draft({
          type: 'identification',
          en: { correctAnswer: 'Andrés Bonifacio', acceptedAnswers: ['  ANDRÉS   BONIFACIO  '] },
          tl: { correctAnswer: 'Andrés Bonifacio' },
        }),
      ),
    ).toMatch(/^English: .*listed twice/);

    expect(
      validateQuizDraft(
        draft({
          type: 'identification',
          en: { correctAnswer: 'A' },
          tl: { correctAnswer: 'A', acceptedAnswers: ['B', 'b'] },
        }),
      ),
    ).toMatch(/^Tagalog: .*listed twice/);

    // The same answer in both languages is expected, not a duplicate.
    expect(
      validateQuizDraft(
        draft({ type: 'identification', en: { correctAnswer: 'Rizal' }, tl: { correctAnswer: 'Rizal' } }),
      ),
    ).toBeNull();
  });

  it('rejects more than 20 alternatives in either language', () => {
    expect(
      validateQuizDraft(
        draft({
          type: 'identification',
          en: { correctAnswer: 'A', acceptedAnswers: Array.from({ length: 21 }, (_, i) => `alt ${i}`) },
          tl: { correctAnswer: 'A' },
        }),
      ),
    ).toMatch(/^English: .*20/);
  });

  it('rejects an alternative over 200 characters', () => {
    expect(
      validateQuizDraft(
        draft({
          type: 'identification',
          en: { correctAnswer: 'A' },
          tl: { correctAnswer: 'A', acceptedAnswers: ['x'.repeat(201)] },
        }),
      ),
    ).toMatch(/^Tagalog: .*200/);
  });

  it('requires a marked choice for multiple choice', () => {
    expect(validateQuizDraft({ ...multipleChoiceDraft, correctChoice: null })).toMatch(/Mark which choice/);
  });

  it('rejects a choice written in only one language, naming the missing one', () => {
    expect(
      validateQuizDraft(
        draft({
          correctChoice: 0,
          en: { choices: ['Red', 'Blue', 'Green'] },
          tl: { choices: ['Pula', 'Asul', ''] },
        }),
      ),
    ).toBe('Tagalog: Choice C is empty, but it is filled in the other language.');
  });

  it('checks identical choices per language', () => {
    expect(
      validateQuizDraft(
        draft({ correctChoice: 0, en: { choices: ['A', 'A'] }, tl: { choices: ['A', 'B'] } }),
      ),
    ).toBe('English: Two choices are identical.');
  });

  it('checks the enumeration pool and required count against each language', () => {
    expect(validateQuizDraft(enumerationDraft)).toBeNull();
    expect(
      validateQuizDraft({ ...enumerationDraft, en: { ...enumerationDraft.en, answerPool: ['a'] } }),
    ).toMatch(/^English: .*10/);
    // 12 required: Tagalog has 12 entries, English only 10.
    expect(
      validateQuizDraft({
        ...enumerationDraft,
        requiredAnswers: 12,
        tl: { ...enumerationDraft.tl, answerPool: pool('Sagot', 12) },
      }),
    ).toBe('English: Required answers cannot exceed the size of the answer pool.');
  });

  it('requires the mini-lesson in both languages or neither', () => {
    expect(
      validateQuizDraft({ ...multipleChoiceDraft, tl: { ...multipleChoiceDraft.tl, miniLesson: 'Aralin' } }),
    ).toMatch(/both English and Tagalog/);
  });
});

describe('same answer in both languages', () => {
  it('writes a ticked row to both languages', () => {
    const ticked = draft({ same: { choices: [true, false] } });
    const next = setListItem(ticked, 'choices', 0, 'en', 'Rizal');
    expect(next.en.choices).toEqual(['Rizal', '']);
    expect(next.tl.choices).toEqual(['Rizal', '']);
  });

  it('writes an unticked row to one language only', () => {
    const next = setListItem(draft(), 'choices', 1, 'tl', 'Asul');
    expect(next.tl.choices).toEqual(['', 'Asul']);
    expect(next.en.choices).toEqual(['', '']);
  });

  it('ticking copies the English text into Tagalog, or Tagalog when English is empty', () => {
    const base = draft({ type: 'enumeration', en: { answerPool: ['Luzon', ''] }, tl: { answerPool: ['Luson', 'Visayas'] } });
    const first = setSameListItem(base, 'answerPool', 0, true);
    expect(first.tl.answerPool[0]).toBe('Luzon');
    expect(first.same.answerPool[0]).toBe(true);

    const second = setSameListItem(base, 'answerPool', 1, true);
    expect(second.en.answerPool[1]).toBe('Visayas');
  });

  it('unticking keeps the shared text in both languages', () => {
    const ticked = draft({
      en: { choices: ['Rizal', ''] },
      tl: { choices: ['Rizal', ''] },
      same: { choices: [true, false] },
    });
    const next = setSameListItem(ticked, 'choices', 0, false);
    expect(next.same.choices[0]).toBe(false);
    expect(next.en.choices[0]).toBe('Rizal');
    expect(next.tl.choices[0]).toBe('Rizal');
  });

  it('works for identification’s primary answer', () => {
    const base = draft({ type: 'identification', tl: { correctAnswer: 'Rizal' } });
    const ticked = setSameCorrectAnswer(base, true);
    expect(ticked.en.correctAnswer).toBe('Rizal');
    const typed = setCorrectAnswer(ticked, 'en', 'José Rizal');
    expect(typed.tl.correctAnswer).toBe('José Rizal');
    const unticked = setCorrectAnswer(setSameCorrectAnswer(typed, false), 'tl', 'Jose Rizal');
    expect(unticked.en.correctAnswer).toBe('José Rizal');
  });

  it('adds new rows unticked and removes a row from both languages', () => {
    const added = addListRow(draft({ same: { choices: [true, true] } }), 'choices');
    expect(added.same.choices).toEqual([true, true, false]);
    expect(added.en.choices).toHaveLength(3);
    expect(added.tl.choices).toHaveLength(3);

    const removed = removeListRow(
      draft({ en: { choices: ['A', 'B', 'C'] }, tl: { choices: ['a', 'b', 'c'] }, same: { choices: [false, true, false] } }),
      'choices',
      1,
    );
    expect(removed.en.choices).toEqual(['A', 'C']);
    expect(removed.tl.choices).toEqual(['a', 'c']);
    expect(removed.same.choices).toEqual([false, false]);
  });

  it('keeps the correct mark on its choice when a row above it is removed', () => {
    const base = draft({ correctChoice: 2, en: { choices: ['A', 'B', 'C'] }, tl: { choices: ['a', 'b', 'c'] } });
    expect(removeListRow(base, 'choices', 0).correctChoice).toBe(1);
    expect(removeListRow(base, 'choices', 2).correctChoice).toBeNull();
  });
});

describe('hasAnswerContent', () => {
  it('only inspects the fields the current type owns', () => {
    // Enumeration data left in a multiple-choice draft is not this type's content.
    expect(hasAnswerContent(draft({ tl: { answerPool: ['a', 'b'] } }))).toBe(false);
    expect(hasAnswerContent(draft({ type: 'enumeration', tl: { choices: ['a', 'b'] } }))).toBe(false);
    expect(hasAnswerContent(draft({ type: 'identification', en: { choices: ['a', 'b'] } }))).toBe(false);
  });

  it('does not count blank placeholder rows, but counts either language', () => {
    expect(hasAnswerContent(draft())).toBe(false);
    expect(hasAnswerContent(draft({ tl: { choices: ['', '', ''] } }))).toBe(false);
    expect(hasAnswerContent(draft({ tl: { choices: ['Andrés', ''] } }))).toBe(true);
    expect(hasAnswerContent(draft({ en: { choices: ['Andrés', ''] } }))).toBe(true);
  });

  it('detects real content for each type', () => {
    expect(hasAnswerContent(multipleChoiceDraft)).toBe(true);
    expect(hasAnswerContent(enumerationDraft)).toBe(true);
    expect(hasAnswerContent(identificationDraft)).toBe(true);
    expect(hasAnswerContent(draft({ type: 'identification', en: { correctAnswer: 'A' } }))).toBe(true);
    expect(hasAnswerContent(draft({ type: 'identification', tl: { acceptedAnswers: ['', ' '] } }))).toBe(false);
    expect(hasAnswerContent(draft({ type: 'enumeration', tl: { answerPool: ['', ' '] } }))).toBe(false);
  });
});

describe('switchQuestionType', () => {
  it('preserves both languages’ text and clears answers when switching type', () => {
    const next = switchQuestionType({ ...multipleChoiceDraft, same: { ...multipleChoiceDraft.same, choices: [true, true] } }, 'enumeration');
    expect(next.type).toBe('enumeration');
    expect(next.correctChoice).toBeNull();
    for (const lang of ['en', 'tl'] as const) {
      expect(next[lang]).toMatchObject({
        question: multipleChoiceDraft[lang].question,
        hint: multipleChoiceDraft[lang].hint,
        explanation: multipleChoiceDraft[lang].explanation,
        choices: ['', ''],
        correctAnswer: '',
        acceptedAnswers: [],
      });
      expect(next[lang].answerPool).toEqual(Array(MIN_ENUMERATION_POOL).fill(''));
    }
    expect(next.same.choices).toEqual([false, false]);
  });

  it('clears the identification answer when moving between types', () => {
    const next = switchQuestionType(identificationDraft, 'multiple-choice');
    expect(next.en.correctAnswer).toBe('');
    expect(next.tl.acceptedAnswers).toEqual([]);
    expect(next.tl.question).toBe(identificationDraft.tl.question);
  });

  it('does not mutate the draft it was given', () => {
    const before = structuredClone(identificationDraft);
    switchQuestionType(identificationDraft, 'multiple-choice');
    expect(identificationDraft).toEqual(before);
  });
});

describe('toQuizDraft', () => {
  const en = (over: Partial<ApiQuestionEn> = {}): ApiQuestionEn => ({
    question: 'Who founded the Katipunan?',
    hint: null,
    explanation: null,
    miniLesson: null,
    choices: null,
    correctAnswer: null,
    answerPool: null,
    acceptedAnswers: null,
    ...over,
  });

  const api = (over: Partial<ApiQuestion>): ApiQuestion => ({
    id: 'history_1_1',
    category: 'history',
    level: 1,
    activityNum: 1,
    type: 'identification',
    question: 'Q',
    hint: null,
    explanation: null,
    miniLesson: null,
    miniLessonImageUrl: null,
    choices: null,
    correctAnswer: 'Andrés Bonifacio',
    answerPool: null,
    requiredAnswers: null,
    acceptedAnswers: ['Bonifacio'],
    en: null,
    isOverride: true,
    updatedBy: null,
    updatedAt: null,
    ...over,
  });

  it('reads identification answers back out of an API question', () => {
    expect(toQuizDraft(api({})).tl).toMatchObject({
      correctAnswer: 'Andrés Bonifacio',
      acceptedAnswers: ['Bonifacio'],
    });
  });

  it('treats a response with no acceptedAnswers as having none', () => {
    expect(toQuizDraft(api({ acceptedAnswers: null })).tl.acceptedAnswers).toEqual([]);
  });

  it('starts the English fields empty on a question with no English version', () => {
    const d = toQuizDraft(api({ en: null }));
    expect(d.en).toMatchObject({ question: '', hint: '', correctAnswer: '', acceptedAnswers: [''] });
    // Rows stay aligned: English gets a blank row for every Tagalog one.
    expect(d.en.acceptedAnswers).toHaveLength(d.tl.acceptedAnswers.length);
    expect(d.same.correctAnswer).toBe(false);
  });

  it('ticks only the rows that hold the same non-empty text in both languages', () => {
    const d = toQuizDraft(
      api({
        type: 'multiple-choice',
        choices: ['Andrés Bonifacio', 'Pula', ''],
        correctAnswer: 'Andrés Bonifacio',
        acceptedAnswers: null,
        en: en({ choices: ['Andrés Bonifacio', 'Red', ''], correctAnswer: 'Andrés Bonifacio' }),
      }),
    );
    expect(d.same.choices).toEqual([true, false, false]);
    expect(d.correctChoice).toBe(0);
  });

  it('pads both languages to the same number of rows', () => {
    const d = toQuizDraft(
      api({
        type: 'multiple-choice',
        choices: ['A', 'B'],
        correctAnswer: 'B',
        acceptedAnswers: null,
        en: en({ choices: ['A', 'B', 'C'], correctAnswer: 'B' }),
      }),
    );
    expect(d.tl.choices).toEqual(['A', 'B', '']);
    expect(d.en.choices).toEqual(['A', 'B', 'C']);
    expect(d.correctChoice).toBe(1);
  });

  it('reads the English identification answers into their own fields', () => {
    const d = toQuizDraft(
      api({ en: en({ correctAnswer: 'Andrés Bonifacio', acceptedAnswers: ['Andres'] }) }),
    );
    expect(d.en.correctAnswer).toBe('Andrés Bonifacio');
    expect(d.same.correctAnswer).toBe(true);
    expect(d.en.acceptedAnswers).toEqual(['Andres']);
    expect(d.same.acceptedAnswers).toEqual([false]);
  });
});

describe('mini-lesson', () => {
  const lesson = 'Ang Katipunan ay lihim na samahang itinatag ni Andres Bonifacio noong 1892.';
  const enLesson = 'The Katipunan was a secret society founded by Andres Bonifacio in 1892.';

  it('loads the stored mini-lesson into the draft', () => {
    const question = { type: 'multiple-choice', question: 'Q', miniLesson: lesson } as ApiQuestion;
    expect(toQuizDraft(question).tl.miniLesson).toBe(lesson);
  });

  it('reads a question stored before mini-lessons existed as an empty field', () => {
    const question = { type: 'multiple-choice', question: 'Q', miniLesson: null } as ApiQuestion;
    expect(toQuizDraft(question).tl.miniLesson).toBe('');
  });

  it.each([
    ['multiple-choice', multipleChoiceDraft],
    ['enumeration', enumerationDraft],
    ['identification', identificationDraft],
  ])('sends the mini-lesson in both languages on a %s question', (_label, base) => {
    expect(
      toQuestionRequest({
        ...base,
        en: { ...base.en, miniLesson: enLesson },
        tl: { ...base.tl, miniLesson: lesson },
      }),
    ).toMatchObject({ miniLesson: lesson, en: { miniLesson: enLesson } });
  });

  it('sends null rather than an empty string when there is no mini-lesson', () => {
    expect(
      toQuestionRequest({ ...multipleChoiceDraft, tl: { ...multipleChoiceDraft.tl, miniLesson: '   ' } }),
    ).toMatchObject({ miniLesson: null, en: { miniLesson: null } });
  });

  it('keeps the mini-lesson when the question type changes', () => {
    // It teaches the topic, so it survives the switch exactly as the question,
    // hint and explanation do — only the answer fields are reset.
    const switched = switchQuestionType(
      { ...multipleChoiceDraft, tl: { ...multipleChoiceDraft.tl, miniLesson: lesson } },
      'identification',
    );
    expect(switched.tl.miniLesson).toBe(lesson);
  });

  it('is not answer content, so a mini-lesson alone does not warn on type change', () => {
    expect(hasAnswerContent(draft({ tl: { miniLesson: lesson } }))).toBe(false);
  });
});

describe('mini-lesson image', () => {
  const url = 'https://storage.googleapis.com/juanwise/question-images/history/abc.jpg';

  it('reads the stored image into the draft', () => {
    const question = {
      type: 'multiple-choice',
      question: 'Q',
      miniLessonImageUrl: url,
    } as ApiQuestion;
    expect(toQuizDraft(question).miniLessonImageUrl).toBe(url);
  });

  it('reads a question authored before the field existed as having no image', () => {
    const question = {
      type: 'multiple-choice',
      question: 'Q',
      miniLessonImageUrl: null,
    } as ApiQuestion;
    expect(toQuizDraft(question).miniLessonImageUrl).toBe('');
  });

  it('sends the image on every save, so a full overwrite cannot clear it', () => {
    expect(
      toQuestionRequest({ ...multipleChoiceDraft, miniLessonImageUrl: url }),
    ).toMatchObject({ miniLessonImageUrl: url });
  });

  it('sends null rather than an empty string when there is no image', () => {
    expect(
      toQuestionRequest({ ...multipleChoiceDraft, miniLessonImageUrl: '   ' }),
    ).toMatchObject({ miniLessonImageUrl: null });
  });

  it('survives a type change, the way the mini-lesson text does', () => {
    const switched = switchQuestionType(
      { ...multipleChoiceDraft, miniLessonImageUrl: url },
      'enumeration',
    );
    expect(switched.miniLessonImageUrl).toBe(url);
  });

  it('does not count as answer content a type change would destroy', () => {
    expect(hasAnswerContent(draft({ miniLessonImageUrl: url }))).toBe(false);
  });

  it('is sent once, at the top level — English has no picture of its own', () => {
    const request = toQuestionRequest({ ...multipleChoiceDraft, miniLessonImageUrl: url });
    expect(request.en).not.toHaveProperty('miniLessonImageUrl');
  });
});
