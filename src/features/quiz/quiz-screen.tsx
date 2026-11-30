import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import {
  contentApi,
  errorMessage,
  mediaApi,
  packsApi,
  type ApiCategoryKey,
  type ApiQuestion,
  type ApiQuestionType,
} from '@/shared/api';
import {
  Badge,
  Banner,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  Loading,
  Select,
  Textarea,
} from '@/shared/components/ui';
import { useAsync } from '@/shared/lib/use-async';
import { categoryColor, categoryMeta } from '@/shared/theme/colors';
import {
  LANGS,
  LANG_LABELS,
  MAX_ACCEPTED_ANSWERS,
  MAX_CHOICES,
  MIN_CHOICES,
  MIN_ENUMERATION_POOL,
  addListRow,
  hasAnswerContent,
  removeListRow,
  setCorrectAnswer,
  setListItem,
  setSameCorrectAnswer,
  setSameListItem,
  switchQuestionType,
  toQuestionRequest,
  toQuizDraft,
  validateQuizDraft,
  type Lang,
  type QuizDraft,
} from './quiz-draft';

/**
 * The quiz authoring screen.
 *
 * Every category has 5 levels, each with 6 default activities (juanwise-be
 * `shared/constants.ts`), and `GET /packs/:id/questions` returns every one of
 * them — an unauthored one comes back with the seeded default and
 * `isOverride: false`. After those come any custom questions the teacher
 * added (7..N, at most 10), so the number of items a level returns is its quiz
 * size N. The only slot this screen invents is the blank draft for N+1, which
 * does not exist until it is saved.
 */
const LEVELS = [1, 2, 3, 4, 5];
/** Questions 1-6 always exist and revert to a default; 7-10 are added and deleted. */
const DEFAULT_ACTIVITIES = 6;
const MAX_ACTIVITIES = 10;

/** The unsaved draft for a new custom question — same type as the level's question 6. */
function blankQuestion(
  category: ApiCategoryKey,
  level: number,
  activityNum: number,
  type: ApiQuestionType,
): ApiQuestion {
  return {
    id: `${category}_${level}_${activityNum}`,
    category,
    level,
    activityNum,
    type,
    question: '',
    hint: null,
    explanation: null,
    miniLesson: null,
    miniLessonImageUrl: null,
    choices: null,
    correctAnswer: null,
    answerPool: null,
    requiredAnswers: null,
    acceptedAnswers: null,
    // No English version yet: the editor starts its English fields empty.
    en: null,
    isOverride: false,
    updatedBy: null,
    updatedAt: null,
  };
}

const QUESTION_TYPES: { key: ApiQuestionType; label: string; description: string }[] = [
  { key: 'multiple-choice', label: 'Multiple choice', description: 'Students choose one correct answer.' },
  { key: 'enumeration', label: 'Enumeration', description: 'Students supply several answers.' },
  { key: 'identification', label: 'Identification', description: 'Students type one answer.' },
];

const TYPE_LABELS: Record<ApiQuestionType, string> = {
  'multiple-choice': 'Multiple choice',
  enumeration: 'Enumeration',
  identification: 'Identification',
};

const ANSWER_HINTS: Record<ApiQuestionType, string> = {
  'multiple-choice':
    'Click a circle to mark the correct answer — it is marked in both languages. Two to eight choices.',
  enumeration: 'The game shows a subset of the pool and asks for the required number of answers.',
  identification: 'Capitalization and extra spaces are ignored.',
};

/** The free-text fields each language has, as opposed to its answer lists. */
type LangTextKey = 'question' | 'hint' | 'explanation' | 'miniLesson';

/** Rows with text in either language — a row filled only in English is still content. */
const filledRows = (en: string[], tl: string[]) =>
  tl.filter((value, i) => value.trim() || en[i]?.trim()).length;

/**
 * Names the answer content a type change would discard, so the warning says
 * what is actually at stake rather than "your answers".
 */
function answerContentSummary(draft: QuizDraft): string {
  if (draft.type === 'multiple-choice') {
    const choices = filledRows(draft.en.choices, draft.tl.choices);
    const marked = draft.correctChoice !== null ? ' and the answer you marked correct' : '';
    return `${choices} ${choices === 1 ? 'choice' : 'choices'}${marked}`;
  }

  if (draft.type === 'identification') {
    const alternatives = filledRows(draft.en.acceptedAnswers, draft.tl.acceptedAnswers);
    const primary =
      draft.en.correctAnswer.trim() || draft.tl.correctAnswer.trim() ? 'the correct answer' : '';
    const extra = alternatives
      ? `${alternatives} other accepted ${alternatives === 1 ? 'answer' : 'answers'}`
      : '';
    return [primary, extra].filter(Boolean).join(' and ');
  }

  const pool = filledRows(draft.en.answerPool, draft.tl.answerPool);
  return `an answer pool of ${pool} ${pool === 1 ? 'entry' : 'entries'}`;
}

export default function QuizScreen() {
  const { packId } = useParams<{ packId: string }>();

  if (!packId) {
    return <Banner tone="error">This pack could not be identified.</Banner>;
  }

  return <QuizScreenForPack packId={packId} />;
}

/**
 * `packId` is guaranteed present at runtime — this screen only ever mounts
 * under a route that supplies `:packId` — but `useParams` types it as
 * possibly `undefined`. Splitting the "no packId" guard into the outer
 * component lets every hook below take a real, non-optional `string` rather
 * than reaching for a non-null assertion at each call site.
 */
function QuizScreenForPack({ packId }: { packId: string }) {
  const [category, setCategory] = useState<ApiCategoryKey>('history');
  const [level, setLevel] = useState(1);
  const [activityNum, setActivityNum] = useState(1);
  // True while the blank draft for question N+1 is open; nothing exists yet.
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const pack = useAsync(() => packsApi.get(packId), [packId]);
  const questions = useAsync(
    () => contentApi.questions(packId, { category, level }),
    [packId, category, level],
  );

  // The level's quiz size N: 6 defaults plus any custom questions.
  const count = questions.data?.length || DEFAULT_ACTIVITIES;
  const activities = Array.from({ length: count }, (_, i) => i + 1);

  // The draft stays "new" until the reload after its save brings it back.
  const drafting = adding && !questions.data?.some((q) => q.activityNum === activityNum);
  useEffect(() => {
    if (adding && !drafting) setAdding(false);
  }, [adding, drafting]);

  // A level with fewer questions than the one selected (another level, or a
  // question just deleted) lands on its last question rather than on nothing.
  useEffect(() => {
    if (!adding && questions.data && activityNum > questions.data.length) {
      setActivityNum(Math.max(1, questions.data.length));
    }
  }, [adding, questions.data, activityNum]);

  const selected = useMemo(() => {
    const existing = questions.data?.find((q) => q.activityNum === activityNum);
    if (existing) return existing;
    if (!adding) return null;
    const type =
      questions.data?.find((q) => q.activityNum === DEFAULT_ACTIVITIES)?.type ?? 'multiple-choice';
    return blankQuestion(category, level, activityNum, type);
  }, [questions.data, activityNum, adding, category, level]);

  const selectActivity = (num: number) => {
    setAdding(false);
    setDeleteError(null);
    setActivityNum(num);
  };

  const startAdding = () => {
    setDeleteError(null);
    setAdding(true);
    setActivityNum(count + 1);
  };

  const cancelAdding = () => selectActivity(count);

  const deleteLast = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await contentApi.deleteQuestion(packId, category, level, activityNum);
      setConfirmDelete(false);
      setActivityNum(activityNum - 1);
      questions.reload();
    } catch (err) {
      setConfirmDelete(false);
      setDeleteError(errorMessage(err, 'The question could not be deleted.'));
    } finally {
      setDeleting(false);
    }
  };

  // Only the last custom question can be deleted, so a level never has a gap.
  const canDelete =
    !drafting && activityNum > DEFAULT_ACTIVITIES && activityNum === count && selected !== null;

  return (
    <>
      <Card
        title="Choose an activity"
        hint={`Editing "${pack.data?.name ?? '…'}" — every category has 5 levels of 6 activities, and you can add quiz questions up to ${MAX_ACTIVITIES} per level.`}
      >
        <div className="grid" style={{ gap: 14 }}>
          <div className="row">
            <Field label="Category">
              <Select
                value={category}
                onChange={(e) => {
                  setAdding(false);
                  setDeleteError(null);
                  setCategory(e.target.value as ApiCategoryKey);
                }}
                style={{ width: 220 }}
              >
                {categoryMeta.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Level">
              <Select
                value={level}
                onChange={(e) => {
                  setAdding(false);
                  setDeleteError(null);
                  setLevel(Number(e.target.value));
                }}
                style={{ width: 120 }}
              >
                {LEVELS.map((l) => (
                  <option key={l} value={l}>
                    Level {l}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div>
            <div className="field__label" style={{ marginBottom: 8 }}>
              Activity
            </div>
            <div className="row">
              {activities.map((num) => {
                const question = questions.data?.find((q) => q.activityNum === num);
                const authored = question?.isOverride ?? false;
                const added = num > DEFAULT_ACTIVITIES;
                const active = !drafting && num === activityNum;
                return (
                  <button
                    key={num}
                    onClick={() => selectActivity(num)}
                    className="btn btn--secondary"
                    style={{
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: 2,
                      minWidth: 118,
                      borderColor: active ? categoryColor(category) : undefined,
                      boxShadow: active ? `0 0 0 2px ${categoryColor(category)}22` : undefined,
                    }}
                  >
                    <span>
                      Activity {num} {added && <Badge tone="blue">Added</Badge>}
                    </span>
                    <span className="table__sub" style={{ fontWeight: 500 }}>
                      {added ? '✅ Custom question' : authored ? '✅ Authored' : '○ Default'}
                    </span>
                  </button>
                );
              })}
              {drafting ? (
                <button
                  key="new"
                  className="btn btn--secondary"
                  aria-current="true"
                  style={{
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 2,
                    minWidth: 118,
                    borderColor: categoryColor(category),
                    borderStyle: 'dashed',
                  }}
                >
                  <span>Activity {activityNum}</span>
                  <span className="table__sub" style={{ fontWeight: 500 }}>
                    New — not saved
                  </span>
                </button>
              ) : (
                count < MAX_ACTIVITIES &&
                !questions.loading &&
                !questions.error && (
                  <button
                    key="add"
                    onClick={startAdding}
                    className="btn btn--secondary"
                    style={{ minWidth: 118, borderStyle: 'dashed' }}
                  >
                    + Add question
                  </button>
                )
              )}
            </div>
          </div>

          {drafting && (
            <Banner tone="info">
              New question {activityNum} for level {level}. Nothing is added until you choose Save
              changes.{' '}
              <Button variant="ghost" small onClick={cancelAdding}>
                Cancel
              </Button>
            </Banner>
          )}

          {deleteError && <Banner tone="error">{deleteError}</Banner>}

          {canDelete && (
            <div>
              <Button variant="danger" small onClick={() => setConfirmDelete(true)}>
                Delete question
              </Button>
            </div>
          )}

          <ConfirmDialog
            open={confirmDelete}
            title={`Delete question ${activityNum}?`}
            confirmLabel="Delete question"
            cancelLabel="Keep it"
            danger
            busy={deleting}
            onConfirm={() => void deleteLast()}
            onCancel={() => setConfirmDelete(false)}
          >
            <p>
              Level {level} goes back to {activityNum - 1} questions for every player of this pack.
            </p>
            <p className="dialog__warning">This cannot be undone.</p>
          </ConfirmDialog>
        </div>
      </Card>

      {questions.loading ? (
        <Loading label="Loading activities…" />
      ) : questions.error ? (
        <Banner tone="error">{questions.error}</Banner>
      ) : selected ? (
        <QuestionEditor
          key={selected.id}
          question={selected}
          packId={packId}
          category={category}
          level={level}
          activityNum={activityNum}
          onSaved={questions.reload}
        />
      ) : null}
    </>
  );
}

function QuestionEditor({
  question,
  packId,
  category,
  level,
  activityNum,
  onSaved,
}: {
  question: ApiQuestion;
  packId: string;
  category: ApiCategoryKey;
  level: number;
  activityNum: number;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<QuizDraft>(() => toQuizDraft(question));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState<'save' | 'revert' | null>(null);
  // The type the admin picked but has not confirmed losing their answers for.
  const [pendingType, setPendingType] = useState<ApiQuestionType | null>(null);
  const [uploading, setUploading] = useState(false);
  const pictureInput = useRef<HTMLInputElement>(null);
  // The category colour marks the selected card only. Actions stay JuanWise
  // blue, so "which type is this" and "what can I press" read differently.
  const accent = categoryColor(category);

  // A different slot mounts a fresh editor (`key` on the element), but the same
  // slot reloading after a save should pick up what the server stored.
  useEffect(() => {
    setDraft(toQuizDraft(question));
  }, [question]);

  /**
   * The file goes straight to Cloud Storage with a signed URL; only the public
   * URL lands in the draft. Nothing reaches the question until Save, so backing
   * out leaves the published activity untouched.
   */
  const uploadPicture = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const url = await mediaApi.upload(file, 'question-image', { categoryKey: category });
      patch({ miniLessonImageUrl: url });
    } catch (err) {
      setError(errorMessage(err, 'Could not upload the picture.'));
    } finally {
      setUploading(false);
      // Clear the input so re-picking the same file fires `change` again.
      if (pictureInput.current) pictureInput.current.value = '';
    }
  };

  const patch = (next: Partial<QuizDraft>) => {
    setDraft((current) => ({ ...current, ...next }));
    setSaved(false);
    setError(null);
  };

  /**
   * Switching type clears the previous type's answers, so it only happens
   * silently when there is nothing to lose.
   */
  const requestType = (nextType: ApiQuestionType) => {
    if (nextType === draft.type) return;
    if (hasAnswerContent(draft)) setPendingType(nextType);
    else patch(switchQuestionType(draft, nextType));
  };

  const confirmTypeChange = () => {
    if (pendingType) patch(switchQuestionType(draft, pendingType));
    setPendingType(null);
  };

  /**
   * Every row edit goes through the pure helpers in quiz-draft, which keep row
   * i the same answer in both languages and honour the "same answer" box.
   */
  const update = (next: (current: QuizDraft) => QuizDraft) => {
    setDraft(next);
    setSaved(false);
    setError(null);
  };

  const setText = (lang: Lang, field: LangTextKey, value: string) =>
    update((d) => ({ ...d, [lang]: { ...d[lang], [field]: value } }));

  const setChoice = (index: number, lang: Lang, value: string) =>
    update((d) => setListItem(d, 'choices', index, lang, value));

  const removeChoice = (index: number) => update((d) => removeListRow(d, 'choices', index));

  /** Marks row i correct in both languages — it is the same choice in each. */
  const markCorrect = (index: number) => {
    const filled = draft.en.choices[index]?.trim() || draft.tl.choices[index]?.trim();
    if (filled) update((d) => ({ ...d, correctChoice: index }));
  };

  const save = async () => {
    const problem = validateQuizDraft(draft);
    if (problem) {
      setError(problem);
      return;
    }

    setBusy('save');
    setError(null);
    try {
      await contentApi.upsertQuestion(packId, category, level, activityNum, toQuestionRequest(draft));
      setSaved(true);
      onSaved();
    } catch (err) {
      setError(errorMessage(err, 'The activity could not be saved.'));
    } finally {
      setBusy(null);
    }
  };

  const revert = async () => {
    if (!window.confirm('Discard your edits and restore the built-in question for this activity?'))
      return;

    setBusy('revert');
    setError(null);
    try {
      await contentApi.revertQuestion(packId, category, level, activityNum);
      setSaved(false);
      onSaved();
    } catch (err) {
      setError(errorMessage(err, 'The activity could not be reverted.'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card
      title={`Level ${level} · Activity ${activityNum}`}
      hint={
        activityNum > DEFAULT_ACTIVITIES && !question.isOverride
          ? 'A new custom question. Saving adds it to this level for every player.'
          : question.isOverride
          ? `Authored content — last saved ${question.updatedAt ? new Date(question.updatedAt).toLocaleString() : 'recently'}`
          : 'Showing the built-in question. Saving replaces it for every player.'
      }
      actions={
        <>
          {question.isOverride ? <Badge tone="green">Authored</Badge> : <Badge>Default</Badge>}
          {/* Custom questions (7+) have no default; they are deleted from the picker instead. */}
          {question.isOverride && activityNum <= DEFAULT_ACTIVITIES && (
            <Button variant="secondary" small onClick={revert} busy={busy === 'revert'}>
              Revert to default
            </Button>
          )}
          <Button onClick={save} busy={busy === 'save'}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="grid" style={{ gap: 16 }}>
        {error && <Banner tone="error">{error}</Banner>}
        {saved && !error && <Banner tone="success">Saved. Every player sees this now.</Banner>}

        <ConfirmDialog
          open={pendingType !== null}
          title={`Change to ${pendingType ? TYPE_LABELS[pendingType] : ''}?`}
          confirmLabel="Change and clear answers"
          cancelLabel={`Keep ${TYPE_LABELS[draft.type]}`}
          danger
          onConfirm={confirmTypeChange}
          onCancel={() => setPendingType(null)}
        >
          <p>Your question, hint, explanation, and mini-lesson will stay.</p>
          <p className="dialog__warning">
            This removes {answerContentSummary(draft)}. Nothing is saved until you choose Save
            changes.
          </p>
        </ConfirmDialog>

        <fieldset className="quiz-types">
          <legend className="quiz-section__legend">1. Choose question type</legend>
          <div className="quiz-types__grid">
            {QUESTION_TYPES.map((option) => {
              const selected = draft.type === option.key;
              return (
                <label
                  key={option.key}
                  className={`quiz-type ${selected ? 'quiz-type--selected' : ''}`}
                  style={selected ? { borderColor: accent, boxShadow: `0 0 0 1px ${accent}` } : undefined}
                >
                  <input
                    type="radio"
                    className="quiz-type__radio"
                    name={`question-type-${level}-${activityNum}`}
                    value={option.key}
                    checked={selected}
                    onChange={() => requestType(option.key)}
                  />
                  <span className="quiz-type__name">{option.label}</span>
                  <span className="quiz-type__desc">{option.description}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <section className="quiz-section">
          <h3 className="quiz-section__legend">2. Write the question</h3>
          <LangTextFields
            name="Question"
            // The section heading already says what this is.
            showName={false}
            multiline
            values={{ en: draft.en.question, tl: draft.tl.question }}
            onChange={(lang, value) => setText(lang, 'question', value)}
            placeholders={{
              en: 'Who is considered the national hero of the Philippines?',
              tl: 'Sino ang itinuturing na pambansang bayani ng Pilipinas?',
            }}
          />
        </section>

        <section className="quiz-section">
          <h3 className="quiz-section__legend">3. Configure the answer</h3>
          <p className="quiz-section__hint">{ANSWER_HINTS[draft.type]}</p>

          {draft.type === 'multiple-choice' && (
            <div className="grid" style={{ gap: 10 }}>
              <LangHeader marker />
              {draft.tl.choices.map((_, index) => {
                const isCorrect = draft.correctChoice === index;
                const letter = String.fromCharCode(65 + index);
                return (
                  <AnswerRow
                    key={index}
                    name={`Choice ${letter}`}
                    className={isCorrect ? 'choice--correct' : ''}
                    values={{ en: draft.en.choices[index], tl: draft.tl.choices[index] }}
                    same={draft.same.choices[index]}
                    onChange={(lang, value) => setChoice(index, lang, value)}
                    onSameChange={(same) => update((d) => setSameListItem(d, 'choices', index, same))}
                    placeholders={{ en: `Choice ${letter}`, tl: `Pagpipilian ${letter}` }}
                    marker={
                      <button
                        type="button"
                        className="choice__marker"
                        title="Mark as the correct answer"
                        aria-label={`Mark choice ${index + 1} as correct`}
                        onClick={() => markCorrect(index)}
                      >
                        {isCorrect ? '✓' : letter}
                      </button>
                    }
                    remove={
                      <Button
                        variant="ghost"
                        small
                        onClick={() => removeChoice(index)}
                        disabled={draft.tl.choices.length <= MIN_CHOICES}
                        title={
                          draft.tl.choices.length <= MIN_CHOICES
                            ? `A question needs at least ${MIN_CHOICES} choices`
                            : 'Remove this choice'
                        }
                      >
                        ✕
                      </Button>
                    }
                  />
                );
              })}

              <div>
                <Button
                  variant="secondary"
                  small
                  onClick={() => update((d) => addListRow(d, 'choices'))}
                  disabled={draft.tl.choices.length >= MAX_CHOICES}
                >
                  + Add choice
                </Button>
              </div>
            </div>
          )}

          {draft.type === 'identification' && (
            <div className="grid" style={{ gap: 14 }}>
              <div className="field">
                <span className="field__label">Correct answer</span>
                <div className="grid" style={{ gap: 10 }}>
                  <LangHeader />
                  <AnswerRow
                    name="Correct answer"
                    values={{ en: draft.en.correctAnswer, tl: draft.tl.correctAnswer }}
                    same={draft.same.correctAnswer}
                    onChange={(lang, value) => update((d) => setCorrectAnswer(d, lang, value))}
                    onSameChange={(same) => update((d) => setSameCorrectAnswer(d, same))}
                    placeholders={{ en: 'Andrés Bonifacio', tl: 'Andrés Bonifacio' }}
                  />
                </div>
              </div>

              <div className="field">
                <span className="field__label">Other accepted answers</span>
                <div className="grid" style={{ gap: 10 }}>
                  {draft.tl.acceptedAnswers.length > 0 && <LangHeader />}
                  {draft.tl.acceptedAnswers.map((_, index) => (
                    <AnswerRow
                      key={index}
                      name={`Accepted answer ${index + 1}`}
                      values={{
                        en: draft.en.acceptedAnswers[index],
                        tl: draft.tl.acceptedAnswers[index],
                      }}
                      same={draft.same.acceptedAnswers[index]}
                      onChange={(lang, value) =>
                        update((d) => setListItem(d, 'acceptedAnswers', index, lang, value))
                      }
                      onSameChange={(same) =>
                        update((d) => setSameListItem(d, 'acceptedAnswers', index, same))
                      }
                      placeholders={{ en: 'Andres Bonifacio', tl: 'Andres Bonifacio' }}
                      remove={
                        <Button
                          variant="ghost"
                          small
                          onClick={() => update((d) => removeListRow(d, 'acceptedAnswers', index))}
                          title="Remove this accepted answer"
                          aria-label={`Remove accepted answer ${index + 1}`}
                        >
                          ✕
                        </Button>
                      }
                    />
                  ))}

                  <div>
                    <Button
                      variant="secondary"
                      small
                      onClick={() => update((d) => addListRow(d, 'acceptedAnswers'))}
                      disabled={draft.tl.acceptedAnswers.length >= MAX_ACCEPTED_ANSWERS}
                      title={
                        draft.tl.acceptedAnswers.length >= MAX_ACCEPTED_ANSWERS
                          ? `At most ${MAX_ACCEPTED_ANSWERS} other accepted answers`
                          : undefined
                      }
                    >
                      + Add accepted answer
                    </Button>
                  </div>
                </div>
                <span className="field__hint">
                  Optional. Add a row for each spelling that should also pass.
                </span>
              </div>
            </div>
          )}

          {draft.type === 'enumeration' && (
            <div className="grid" style={{ gap: 14 }}>
              {/*
                One row per answer rather than one line per answer in a text
                box: each answer needs its own "same in both languages" box, and
                row i has to be the same answer in English and Tagalog.
              */}
              <div className="field">
                <span className="field__label">Answer pool</span>
                <div className="grid" style={{ gap: 10 }}>
                  <LangHeader />
                  {draft.tl.answerPool.map((_, index) => (
                    <AnswerRow
                      key={index}
                      name={`Pool answer ${index + 1}`}
                      values={{ en: draft.en.answerPool[index], tl: draft.tl.answerPool[index] }}
                      same={draft.same.answerPool[index]}
                      onChange={(lang, value) =>
                        update((d) => setListItem(d, 'answerPool', index, lang, value))
                      }
                      onSameChange={(same) =>
                        update((d) => setSameListItem(d, 'answerPool', index, same))
                      }
                      placeholders={{ en: 'Luzon', tl: 'Luzon' }}
                      remove={
                        <Button
                          variant="ghost"
                          small
                          onClick={() => update((d) => removeListRow(d, 'answerPool', index))}
                          disabled={draft.tl.answerPool.length <= MIN_ENUMERATION_POOL}
                          title={
                            draft.tl.answerPool.length <= MIN_ENUMERATION_POOL
                              ? `The pool needs at least ${MIN_ENUMERATION_POOL} answers`
                              : 'Remove this answer'
                          }
                          aria-label={`Remove pool answer ${index + 1}`}
                        >
                          ✕
                        </Button>
                      }
                    />
                  ))}
                  <div>
                    <Button
                      variant="secondary"
                      small
                      onClick={() => update((d) => addListRow(d, 'answerPool'))}
                    >
                      + Add answer
                    </Button>
                  </div>
                </div>
                <span className="field__hint">
                  At least {MIN_ENUMERATION_POOL} in each language — the game shows a subset of
                  these.
                </span>
              </div>
              <Field label="Required answers" hint="How many the student must get for a pass. The same in both languages.">
                <Input
                  type="number"
                  min={1}
                  value={draft.requiredAnswers}
                  onChange={(e) => patch({ requiredAnswers: Number(e.target.value) })}
                  style={{ width: 120 }}
                />
              </Field>
            </div>
          )}
        </section>

        <LangTextFields
          name="Hint"
          hint="Shown when the player asks for help. Optional."
          values={{ en: draft.en.hint, tl: draft.tl.hint }}
          onChange={(lang, value) => setText(lang, 'hint', value)}
          placeholders={{ en: 'He was born in Calamba, Laguna.', tl: 'Isinilang siya sa Calamba, Laguna.' }}
        />

        <LangTextFields
          name="Explanation"
          hint="Shown after answering. Optional."
          values={{ en: draft.en.explanation, tl: draft.tl.explanation }}
          onChange={(lang, value) => setText(lang, 'explanation', value)}
          placeholders={{
            en: 'Dr. Jose Rizal is the national hero of the Philippines.',
            tl: 'Si Dr. Jose Rizal ang pambansang bayani ng Pilipinas.',
          }}
        />

        {/*
          A paragraph the student reads after the activity, so each language
          gets a tall box — a one-line input would hide most of what was written.
        */}
        <LangTextFields
          name="Mini-lesson"
          multiline
          rows={6}
          hint="The longer write-up on the mini-lessons screen. Falls back to the explanation when empty. Optional, but write it in both languages or neither."
          values={{ en: draft.en.miniLesson, tl: draft.tl.miniLesson }}
          onChange={(lang, value) => setText(lang, 'miniLesson', value)}
          placeholders={{
            en: 'The Katipunan was a secret society founded by Andres Bonifacio on July 7, 1892 in Tondo, Manila...',
            tl: 'Ang Katipunan ay lihim na samahang itinatag ni Andres Bonifacio noong Hulyo 7, 1892 sa Tondo, Maynila...',
          }}
        />

        {/*
          Not wrapped in <Field>, which renders a <label>: a click anywhere
          inside one would reach the hidden file input, so the Remove button
          would re-open the picker on its way to clearing the picture.
        */}
        <div className="field">
          <span className="field__label">Mini-lesson picture</span>
          <input
            ref={pictureInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(e) => void uploadPicture(e.target.files?.[0])}
          />
          {draft.miniLessonImageUrl ? (
            <img
              src={draft.miniLessonImageUrl}
              alt=""
              style={{
                // A square preview rather than a full-width strip: the picture
                // is shown beside the write-up, not as a banner, and a 2000x220
                // letterbox cropped every portrait down to a slice of a face.
                width: '100%', maxWidth: 300, aspectRatio: '1 / 1', objectFit: 'cover',
                borderRadius: 10, border: '1px solid var(--line, #e2e2e2)',
              }}
            />
          ) : (
            <div
              style={{
                // Same box as the preview, so uploading or removing a picture
                // does not shift everything below it.
                width: '100%', maxWidth: 300, aspectRatio: '1 / 1',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                padding: '20px 16px', borderRadius: 10, textAlign: 'center',
                border: '1px dashed var(--line, #d9d9d9)', color: 'var(--muted, #767676)',
                fontSize: 'var(--type-caption)',
              }}
            >
              No picture — the category picture is used instead.
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <Button
              type="button"
              variant="secondary"
              small
              busy={uploading}
              disabled={busy !== null}
              onClick={() => pictureInput.current?.click()}
            >
              {draft.miniLessonImageUrl ? 'Replace picture' : 'Upload picture'}
            </Button>
            {draft.miniLessonImageUrl && !uploading && (
              <Button
                type="button"
                variant="ghost"
                small
                disabled={busy !== null}
                onClick={() => patch({ miniLessonImageUrl: '' })}
              >
                Remove
              </Button>
            )}
          </div>
          <span className="field__hint">
            Shown beside the write-up on the mini-lessons screen, after the student passes the
            activity. It is not shown while the question is being answered, so it cannot give the
            answer away. Optional.
          </span>
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------ bilingual fields */

/**
 * The "English" / "Tagalog" column labels above a list of answer rows. Uses
 * the same grid as `AnswerRow`, so each label sits over its column.
 */
function LangHeader({ marker = false }: { marker?: boolean }) {
  return (
    <div className={`lang-row ${marker ? 'lang-row--marker' : ''}`} aria-hidden="true">
      {marker && <span />}
      {LANGS.map((lang) => (
        <span key={lang} className="lang-row__heading">
          {LANG_LABELS[lang]}
        </span>
      ))}
      <span />
    </div>
  );
}

/**
 * One answer in both languages, with the "same answer" box under it.
 *
 * Ticked, the row shows a single full-width input whose text is both
 * languages' answer — names, dates and numbers rarely translate, and typing
 * them twice invites a typo that makes the two versions disagree. The writing
 * to both languages happens in quiz-draft; this only decides what to show.
 */
function AnswerRow({
  name,
  values,
  same,
  onChange,
  onSameChange,
  placeholders,
  marker,
  remove,
  className = '',
}: {
  /** Names the inputs for screen readers, e.g. "Choice A (English)". */
  name: string;
  values: Record<Lang, string>;
  same: boolean;
  onChange: (lang: Lang, value: string) => void;
  onSameChange: (same: boolean) => void;
  placeholders: Record<Lang, string>;
  marker?: ReactNode;
  remove?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`lang-row ${marker ? 'lang-row--marker' : ''} ${className}`}>
      {marker}
      {same ? (
        <Input
          className="lang-row__shared"
          aria-label={`${name} (English and Tagalog)`}
          // Both languages hold this text while the box is ticked.
          value={values.en}
          onChange={(e) => onChange('en', e.target.value)}
          placeholder={placeholders.en}
        />
      ) : (
        LANGS.map((lang) => (
          <Input
            key={lang}
            aria-label={`${name} (${LANG_LABELS[lang]})`}
            value={values[lang]}
            onChange={(e) => onChange(lang, e.target.value)}
            placeholder={placeholders[lang]}
          />
        ))
      )}
      {remove ?? <span />}
      <label className="check check--compact lang-row__same">
        <input
          type="checkbox"
          checked={same}
          onChange={(e) => onSameChange(e.target.checked)}
          aria-label={`${name}: same answer in English and Tagalog`}
        />
        <span>Same answer in English and Tagalog</span>
      </label>
    </div>
  );
}

/**
 * A free-text field written once per language, English beside Tagalog. No
 * "same" box here: question text and explanations are prose, which is always
 * translated.
 */
function LangTextFields({
  name,
  hint,
  values,
  onChange,
  placeholders,
  multiline = false,
  rows,
  showName = true,
}: {
  name: string;
  showName?: boolean;
  hint?: string;
  values: Record<Lang, string>;
  onChange: (lang: Lang, value: string) => void;
  placeholders: Record<Lang, string>;
  multiline?: boolean;
  rows?: number;
}) {
  return (
    <div className="field" role="group" aria-label={name}>
      {showName && <span className="field__label">{name}</span>}
      <div className="lang-pair">
        {LANGS.map((lang) => {
          const common = {
            'aria-label': `${name} (${LANG_LABELS[lang]})`,
            value: values[lang],
            placeholder: placeholders[lang],
          };
          return (
            <div key={lang} className="lang-pair__col">
              <span className="lang-row__heading" aria-hidden="true">
                {LANG_LABELS[lang]}
              </span>
              {multiline ? (
                <Textarea
                  {...common}
                  rows={rows}
                  style={rows ? undefined : { minHeight: 76 }}
                  onChange={(e) => onChange(lang, e.target.value)}
                />
              ) : (
                <Input {...common} onChange={(e) => onChange(lang, e.target.value)} />
              )}
            </div>
          );
        })}
      </div>
      {hint && <span className="field__hint">{hint}</span>}
    </div>
  );
}
