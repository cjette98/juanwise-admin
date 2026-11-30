import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ApiPack, ApiQuestion } from '@/shared/api';

const upsertQuestion = vi.fn().mockResolvedValue(undefined);
const revertQuestion = vi.fn().mockResolvedValue(undefined);
const deleteQuestion = vi.fn().mockResolvedValue(undefined);
const questions = vi.fn();
const getPack = vi.fn();

vi.mock('@/shared/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/api')>()),
  contentApi: {
    questions: (...args: unknown[]) => questions(...args),
    upsertQuestion: (...args: unknown[]) => upsertQuestion(...args),
    revertQuestion: (...args: unknown[]) => revertQuestion(...args),
    deleteQuestion: (...args: unknown[]) => deleteQuestion(...args),
  },
  packsApi: {
    get: (...args: unknown[]) => getPack(...args),
  },
  // The server's message when there is one, as the real helper does for ApiError.
  errorMessage: (err: unknown, fallback = 'error') =>
    err instanceof Error && err.message ? err.message : fallback,
}));

const { default: QuizScreen } = await import('./quiz-screen');

const pack = (over: Partial<ApiPack> = {}): ApiPack => ({
  id: 'pk_test',
  name: 'Test Pack',
  ownerUid: 'teacher-1',
  origin: 'teacher',
  forkedFrom: null,
  status: 'draft',
  version: 1,
  publishedAt: null,
  showMiniLesson: true,
  classCount: 0,
  createdAt: null,
  updatedAt: null,
  ...over,
});

const question = (over: Partial<ApiQuestion> = {}): ApiQuestion => ({
  id: 'history_1_1',
  category: 'history',
  level: 1,
  activityNum: 1,
  type: 'multiple-choice',
  question: 'Sino ang nagtatag ng Katipunan?',
  hint: 'Itinatag noong 1892.',
  explanation: 'Si Andrés Bonifacio.',
  miniLessonImageUrl: null,
  miniLesson: null,
  choices: ['Andrés Bonifacio', 'José Rizal'],
  correctAnswer: 'Andrés Bonifacio',
  answerPool: null,
  requiredAnswers: null,
  acceptedAnswers: null,
  en: {
    question: 'Who founded the Katipunan?',
    hint: 'Founded in 1892.',
    explanation: 'Andrés Bonifacio did.',
    miniLesson: null,
    choices: ['Andrés Bonifacio', 'José Rizal'],
    correctAnswer: 'Andrés Bonifacio',
    answerPool: null,
    acceptedAnswers: null,
  },
  isOverride: true,
  updatedBy: null,
  updatedAt: null,
  ...over,
});

const renderScreen = async (q: ApiQuestion = question()) => {
  questions.mockResolvedValue([q]);
  getPack.mockResolvedValue(pack());
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/packs/pk_test/quiz']}>
      <Routes>
        <Route path="/packs/:packId/quiz" element={<QuizScreen />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole('radio', { name: /Multiple choice/ });
  return { user };
};

const typeRadio = (name: RegExp) => screen.getByRole('radio', { name });

beforeEach(() => {
  vi.clearAllMocks();
});

describe('quiz type cards', () => {
  it('renders one radio per type with the selected one checked', async () => {
    await renderScreen();
    expect(typeRadio(/Multiple choice/)).toBeChecked();
    expect(typeRadio(/Enumeration/)).not.toBeChecked();
    expect(typeRadio(/Identification/)).not.toBeChecked();
  });

  it('describes each type on its card', async () => {
    await renderScreen();
    expect(screen.getByText('Students choose one correct answer.')).toBeInTheDocument();
    expect(screen.getByText('Students supply several answers.')).toBeInTheDocument();
    expect(screen.getByText('Students type one answer.')).toBeInTheDocument();
  });

  it('numbers the three editing steps', async () => {
    await renderScreen();
    expect(screen.getByText('1. Choose question type')).toBeInTheDocument();
    expect(screen.getByText('2. Write the question')).toBeInTheDocument();
    expect(screen.getByText('3. Configure the answer')).toBeInTheDocument();
  });

  it('switches without asking when the answer section is empty', async () => {
    const { user } = await renderScreen(
      question({ type: 'multiple-choice', choices: null, correctAnswer: null, en: null }),
    );
    await user.click(typeRadio(/Identification/));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(typeRadio(/Identification/)).toBeChecked();
  });
});

describe('confirming a destructive type change', () => {
  it('asks before discarding answers, naming what is lost', async () => {
    const { user } = await renderScreen();
    await user.click(typeRadio(/Identification/));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Change to Identification?')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Your question, hint, explanation, and mini-lesson will stay.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/2 choices and the answer you marked correct/)).toBeInTheDocument();
  });

  it('cancel leaves every field exactly as it was', async () => {
    const { user } = await renderScreen();
    await user.click(typeRadio(/Identification/));
    await user.click(await screen.findByRole('button', { name: 'Keep Multiple choice' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(typeRadio(/Multiple choice/)).toBeChecked();
    expect(screen.getByDisplayValue('Andrés Bonifacio')).toBeInTheDocument();
    expect(screen.getByDisplayValue('José Rizal')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Sino ang nagtatag ng Katipunan?')).toBeInTheDocument();
  });

  it('confirm keeps the common fields and clears the answers', async () => {
    const { user } = await renderScreen();
    await user.click(typeRadio(/Identification/));
    await user.click(await screen.findByRole('button', { name: 'Change and clear answers' }));

    await waitFor(() => expect(typeRadio(/Identification/)).toBeChecked());
    // Question, hint and explanation survive.
    expect(screen.getByDisplayValue('Sino ang nagtatag ng Katipunan?')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Itinatag noong 1892.')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Si Andrés Bonifacio.')).toBeInTheDocument();
    // The multiple-choice answers do not.
    expect(screen.queryByDisplayValue('José Rizal')).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue('Andrés Bonifacio')).not.toBeInTheDocument();
  });
});

describe('identification answer fields', () => {
  const identification = question({
    type: 'identification',
    choices: null,
    correctAnswer: 'Andrés Bonifacio',
    acceptedAnswers: ['Andres Bonifacio'],
    en: {
      question: 'Who founded the Katipunan?',
      hint: 'Founded in 1892.',
      explanation: 'Andrés Bonifacio did.',
      miniLesson: null,
      choices: null,
      correctAnswer: 'Andrés Bonifacio',
      answerPool: null,
      acceptedAnswers: ['Andres Bonifacio'],
    },
  });

  it('shows the primary answer, its alternatives and the matching rule', async () => {
    await renderScreen(identification);
    expect(screen.getByDisplayValue('Andrés Bonifacio')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Andres Bonifacio')).toBeInTheDocument();
    expect(screen.getByText('Capitalization and extra spaces are ignored.')).toBeInTheDocument();
  });

  it('adds and removes alternative rows', async () => {
    const { user } = await renderScreen(identification);
    await user.click(screen.getByRole('button', { name: '+ Add accepted answer' }));
    // A new row starts unticked: one input per language.
    expect(screen.getByLabelText('Accepted answer 2 (English)')).toHaveValue('');
    expect(screen.getByLabelText('Accepted answer 2 (Tagalog)')).toHaveValue('');

    await user.click(screen.getByRole('button', { name: 'Remove accepted answer 1' }));
    await waitFor(() =>
      expect(screen.queryByLabelText(/^Accepted answer 2/)).not.toBeInTheDocument(),
    );
    expect(screen.queryByDisplayValue('Andres Bonifacio')).not.toBeInTheDocument();
  });

  it('sends both languages, dropping blank rows', async () => {
    const { user } = await renderScreen(identification);
    await user.click(screen.getByRole('button', { name: '+ Add accepted answer' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(upsertQuestion).toHaveBeenCalledTimes(1));
    expect(upsertQuestion).toHaveBeenCalledWith('pk_test', 'history', 1, 1, {
      type: 'identification',
      question: 'Sino ang nagtatag ng Katipunan?',
      hint: 'Itinatag noong 1892.',
      explanation: 'Si Andrés Bonifacio.',
      miniLesson: null,
      miniLessonImageUrl: null,
      correctAnswer: 'Andrés Bonifacio',
      acceptedAnswers: ['Andres Bonifacio'],
      en: {
        question: 'Who founded the Katipunan?',
        hint: 'Founded in 1892.',
        explanation: 'Andrés Bonifacio did.',
        miniLesson: null,
        correctAnswer: 'Andrés Bonifacio',
        acceptedAnswers: ['Andres Bonifacio'],
      },
    });
  });

  it('keeps the draft and does not call the API when validation fails', async () => {
    const { user } = await renderScreen(identification);
    await user.click(
      screen.getByRole('checkbox', { name: 'Correct answer: same answer in English and Tagalog' }),
    );
    await user.clear(screen.getByLabelText('Correct answer (Tagalog)'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Tagalog: Write the correct answer.')).toBeInTheDocument();
    expect(upsertQuestion).not.toHaveBeenCalled();
    // The English answer and the alternative are still there to fix.
    expect(screen.getByLabelText('Correct answer (English)')).toHaveValue('Andrés Bonifacio');
    expect(screen.getByDisplayValue('Andres Bonifacio')).toBeInTheDocument();
  });
});

describe('English and Tagalog columns', () => {
  it('labels the columns and shows both versions of the question', async () => {
    await renderScreen();
    expect(screen.getAllByText('English').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Tagalog').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Question (English)')).toHaveValue('Who founded the Katipunan?');
    expect(screen.getByLabelText('Question (Tagalog)')).toHaveValue('Sino ang nagtatag ng Katipunan?');
  });

  it('starts the English fields empty on a question with no English version', async () => {
    await renderScreen(question({ en: null }));
    expect(screen.getByLabelText('Question (English)')).toHaveValue('');
    expect(screen.getByLabelText('Choice A (English)')).toHaveValue('');
    expect(screen.getByLabelText('Choice A (Tagalog)')).toHaveValue('Andrés Bonifacio');
  });

  it('blocks a save with no English version, naming the language', async () => {
    const { user } = await renderScreen(question({ en: null }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('English: Write the question.')).toBeInTheDocument();
    expect(upsertQuestion).not.toHaveBeenCalled();
  });

  it('sends `en` with the marked choice in each language', async () => {
    const { user } = await renderScreen(
      question({
        choices: ['Pula', 'Asul'],
        correctAnswer: 'Pula',
        en: { ...question().en!, choices: ['Red', 'Blue'], correctAnswer: 'Red' },
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Mark choice 2 as correct' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(upsertQuestion).toHaveBeenCalledTimes(1));
    expect(upsertQuestion).toHaveBeenCalledWith(
      'pk_test',
      'history',
      1,
      1,
      expect.objectContaining({
        choices: ['Pula', 'Asul'],
        correctAnswer: 'Asul',
        en: expect.objectContaining({ choices: ['Red', 'Blue'], correctAnswer: 'Blue' }),
      }),
    );
  });
});

describe('same answer in English and Tagalog', () => {
  const sameBox = (name: string) =>
    screen.getByRole('checkbox', { name: `${name}: same answer in English and Tagalog` });

  it('is ticked on load for rows that hold the same text in both languages', async () => {
    await renderScreen(
      question({
        choices: ['Andrés Bonifacio', 'Pula'],
        en: { ...question().en!, choices: ['Andrés Bonifacio', 'Red'] },
      }),
    );
    expect(sameBox('Choice A')).toBeChecked();
    expect(sameBox('Choice B')).not.toBeChecked();
    // A ticked row is one input for both languages.
    expect(screen.getByLabelText('Choice A (English and Tagalog)')).toHaveValue('Andrés Bonifacio');
    expect(screen.getByLabelText('Choice B (English)')).toHaveValue('Red');
    expect(screen.getByLabelText('Choice B (Tagalog)')).toHaveValue('Pula');
  });

  it('writes what is typed in a ticked row to both languages', async () => {
    const { user } = await renderScreen(
      question({ choices: ['Pula', 'Asul'], en: { ...question().en!, choices: ['Red', 'Blue'], correctAnswer: 'Red' }, correctAnswer: 'Pula' }),
    );
    await user.click(screen.getByRole('button', { name: '+ Add choice' }));
    expect(sameBox('Choice C')).not.toBeChecked();
    await user.click(sameBox('Choice C'));
    await user.type(screen.getByLabelText('Choice C (English and Tagalog)'), 'Rizal');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(upsertQuestion).toHaveBeenCalledTimes(1));
    expect(upsertQuestion).toHaveBeenCalledWith(
      'pk_test',
      'history',
      1,
      1,
      expect.objectContaining({
        choices: ['Pula', 'Asul', 'Rizal'],
        en: expect.objectContaining({ choices: ['Red', 'Blue', 'Rizal'] }),
      }),
    );
  });

  it('unticking keeps the shared text in both fields', async () => {
    const { user } = await renderScreen();
    await user.click(sameBox('Choice A'));
    expect(screen.getByLabelText('Choice A (English)')).toHaveValue('Andrés Bonifacio');
    expect(screen.getByLabelText('Choice A (Tagalog)')).toHaveValue('Andrés Bonifacio');
  });

  it('is offered under each enumeration pool answer', async () => {
    const { user } = await renderScreen(
      question({ type: 'enumeration', choices: null, correctAnswer: null, en: null }),
    );
    expect(sameBox('Pool answer 1')).not.toBeChecked();
    await user.click(sameBox('Pool answer 1'));
    await user.type(screen.getByLabelText('Pool answer 1 (English and Tagalog)'), 'Luzon');
    await user.click(sameBox('Pool answer 1'));
    expect(screen.getByLabelText('Pool answer 1 (English)')).toHaveValue('Luzon');
    expect(screen.getByLabelText('Pool answer 1 (Tagalog)')).toHaveValue('Luzon');
  });

  it('is not offered on the question, hint, explanation or mini-lesson', async () => {
    await renderScreen();
    const boxes = screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-label'));
    expect(boxes).toEqual([
      'Choice A: same answer in English and Tagalog',
      'Choice B: same answer in English and Tagalog',
    ]);
  });
});

describe('mini-lesson field', () => {
  const lesson = 'Ang Katipunan ay lihim na samahang itinatag noong 1892 sa Tondo.';

  it('shows the stored mini-lesson in an editable field', async () => {
    await renderScreen(question({ miniLesson: lesson }));
    expect(screen.getByLabelText('Mini-lesson (Tagalog)')).toHaveValue(lesson);
  });

  it('sends what the admin typed into the mini-lesson', async () => {
    const { user } = await renderScreen();
    await user.type(screen.getByLabelText('Mini-lesson (Tagalog)'), lesson);
    await user.type(screen.getByLabelText('Mini-lesson (English)'), 'The Katipunan.');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(upsertQuestion).toHaveBeenCalledTimes(1));
    expect(upsertQuestion).toHaveBeenCalledWith(
      'pk_test',
      'history',
      1,
      1,
      expect.objectContaining({
        miniLesson: lesson,
        en: expect.objectContaining({ miniLesson: 'The Katipunan.' }),
      }),
    );
  });

  it('survives a question type change', async () => {
    const { user } = await renderScreen(
      question({ miniLesson: lesson, choices: null, correctAnswer: null, en: null }),
    );
    await user.click(typeRadio(/Identification/));
    expect(screen.getByLabelText('Mini-lesson (Tagalog)')).toHaveValue(lesson);
  });
});

/** A level of `size` questions: the 6 defaults (authored) then custom ones 7..size. */
const levelOf = (size: number): ApiQuestion[] =>
  Array.from({ length: size }, (_, i) =>
    question({ id: `history_1_${i + 1}`, activityNum: i + 1, question: `Tanong ${i + 1}` }),
  );

const renderLevel = async (size: number) => {
  questions.mockResolvedValue(levelOf(size));
  getPack.mockResolvedValue(pack());
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/packs/pk_test/quiz']}>
      <Routes>
        <Route path="/packs/:packId/quiz" element={<QuizScreen />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole('radio', { name: /Multiple choice/ });
  return { user };
};

const tile = (n: number) => screen.getByRole('button', { name: new RegExp(`^Activity ${n}\\b`) });
const tiles = () => screen.getAllByRole('button', { name: /^Activity \d+/ });

describe('custom quiz questions', () => {
  it('shows one tile per question in the level, marking the added ones', async () => {
    await renderLevel(8);
    expect(tiles()).toHaveLength(8);
    expect(screen.getAllByText('Added')).toHaveLength(2);
    expect(within(tile(7)).getByText('Added')).toBeInTheDocument();
    expect(within(tile(6)).queryByText('Added')).not.toBeInTheDocument();
  });

  it('offers Add question below 10 and hides it at 10', async () => {
    await renderLevel(6);
    expect(screen.getByRole('button', { name: '+ Add question' })).toBeInTheDocument();
  });

  it('hides Add question once the level has 10 questions', async () => {
    await renderLevel(10);
    expect(tiles()).toHaveLength(10);
    expect(screen.queryByRole('button', { name: '+ Add question' })).not.toBeInTheDocument();
  });

  it('opens a blank draft for N+1 and creates nothing until Save', async () => {
    const { user } = await renderLevel(6);
    await user.click(screen.getByRole('button', { name: '+ Add question' }));

    expect(await screen.findByText('Level 1 · Activity 7')).toBeInTheDocument();
    expect(screen.getByText(/Nothing is added until you choose Save changes/)).toBeInTheDocument();
    expect(typeRadio(/Multiple choice/)).toBeChecked();
    expect(screen.getByLabelText('Question (Tagalog)')).toHaveValue('');
    expect(screen.getByLabelText('Question (English)')).toHaveValue('');
    expect(upsertQuestion).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Question (Tagalog)'), 'Bagong tanong?');
    await user.type(screen.getByLabelText('Question (English)'), 'New question?');
    await user.type(screen.getByLabelText('Choice A (Tagalog)'), 'Oo');
    await user.type(screen.getByLabelText('Choice A (English)'), 'Yes');
    await user.type(screen.getByLabelText('Choice B (Tagalog)'), 'Hindi');
    await user.type(screen.getByLabelText('Choice B (English)'), 'No');
    await user.click(screen.getByRole('button', { name: 'Mark choice 1 as correct' }));
    questions.mockResolvedValue(levelOf(7));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(upsertQuestion).toHaveBeenCalledTimes(1));
    expect(upsertQuestion).toHaveBeenCalledWith(
      'pk_test',
      'history',
      1,
      7,
      expect.objectContaining({
        question: 'Bagong tanong?',
        correctAnswer: 'Oo',
        en: expect.objectContaining({ question: 'New question?', correctAnswer: 'Yes' }),
      }),
    );
    await waitFor(() => expect(tiles()).toHaveLength(7));
    expect(await screen.findByText('Level 1 · Activity 7')).toBeInTheDocument();
    expect(screen.queryByText(/Nothing is added until/)).not.toBeInTheDocument();
  });

  it('cancelling the new draft leaves the level as it was', async () => {
    const { user } = await renderLevel(7);
    await user.click(screen.getByRole('button', { name: '+ Add question' }));
    expect(await screen.findByText('Level 1 · Activity 8')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Level 1 · Activity 7')).toBeInTheDocument();
    expect(tiles()).toHaveLength(7);
    expect(screen.getByRole('button', { name: '+ Add question' })).toBeInTheDocument();
    expect(upsertQuestion).not.toHaveBeenCalled();
  });

  it('offers Delete only on the last added question', async () => {
    const { user } = await renderLevel(8);

    await user.click(tile(8));
    expect(await screen.findByRole('button', { name: 'Delete question' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revert to default' })).not.toBeInTheDocument();

    await user.click(tile(7));
    await screen.findByText('Level 1 · Activity 7');
    expect(screen.queryByRole('button', { name: 'Delete question' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revert to default' })).not.toBeInTheDocument();

    await user.click(tile(6));
    await screen.findByText('Level 1 · Activity 6');
    expect(screen.queryByRole('button', { name: 'Delete question' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revert to default' })).toBeInTheDocument();
  });

  it('deletes the last question after confirming and selects the one before', async () => {
    const { user } = await renderLevel(8);
    await user.click(tile(8));
    await user.click(await screen.findByRole('button', { name: 'Delete question' }));

    const dialog = await screen.findByRole('dialog');
    questions.mockResolvedValue(levelOf(7));
    await user.click(within(dialog).getByRole('button', { name: 'Delete question' }));

    await waitFor(() => expect(deleteQuestion).toHaveBeenCalledWith('pk_test', 'history', 1, 8));
    await waitFor(() => expect(tiles()).toHaveLength(7));
    expect(await screen.findByText('Level 1 · Activity 7')).toBeInTheDocument();
  });

  it("shows the server's reason when the delete is refused", async () => {
    deleteQuestion.mockRejectedValueOnce(new Error('Students have already answered this question.'));
    const { user } = await renderLevel(7);
    await user.click(tile(7));
    await user.click(await screen.findByRole('button', { name: 'Delete question' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete question' }));

    expect(await screen.findByText('Students have already answered this question.')).toBeInTheDocument();
    expect(tiles()).toHaveLength(7);
  });
});
