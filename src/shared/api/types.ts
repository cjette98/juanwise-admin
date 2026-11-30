/**
 * Wire types for the JuanWise API — the console's half of what juanwise-app-v2
 * `src/shared/api/types.ts` declares, plus the two admin-only shapes the game
 * never asks for (`ApiGuestLeaderboard`, the `definition_*` category fields).
 *
 * These mirror the zod schemas under juanwise-be `src/modules`, the same ones
 * that generate the Swagger page at `/api/docs`. A field that drifts here shows
 * up as a runtime `undefined`, not a compile error, so keep them in step.
 */

export type ApiRole = 'student' | 'teacher' | 'admin';
export type ApiCategoryKey =
  | 'history'
  | 'culture'
  | 'geography'
  | 'festival'
  | 'national'
  | 'heroes';
export type ApiActivityType = 'quiz' | 'jigsaw';
/** The API has no `null` medal — a failed attempt comes back as `'none'`. */
export type ApiMedal = 'gold' | 'silver' | 'bronze' | 'none';
export type ApiTrophy = 'gold' | 'silver' | 'bronze' | 'none';
export type ApiPace = 'fast' | 'average' | 'slow' | 'none';
export type ApiQuestionType = 'multiple-choice' | 'enumeration' | 'identification';

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

/* ------------------------------------------------------------------- users */

export interface ApiUserProfile {
  uid: string;
  role: ApiRole;
  name: string;
  username: string;
  email: string;
  avatar: string | null;
  photoUrl: string | null;
  age: number | null;
  grade: string | null;
  section: string | null;
  lrn: string | null;
  teacherId: string | null;
  classId: string | null;
  registered: boolean;
  disabled: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  /** Null for an account that registered and never signed in — see W2.1. */
  lastLoginAt: string | null;
  /** When an admin last set this password, so the app can tell the student. */
  passwordResetAt: string | null;
}

export interface ApiCurrentUser extends ApiUserProfile {
  claims: Record<string, unknown>;
  emailVerified: boolean;
}

export interface ListUsersQuery {
  role?: ApiRole;
  grade?: string;
  section?: string;
  limit?: number;
  cursor?: string;
}

/* -------------------------------------------------------------------- auth */

export interface ApiSession {
  idToken: string;
  refreshToken: string;
  /** Lifetime of the ID token in seconds, as a string. */
  expiresIn: string;
  user: ApiUserProfile;
}

export interface ApiTokenPair {
  idToken: string;
  refreshToken: string;
  expiresIn: string;
}

export interface LoginRequest {
  username: string;
  password: string;
}

/* ----------------------------------------------------------------- classes */

export interface ApiAssignment {
  category: ApiCategoryKey;
  gameType: ApiActivityType;
}

export interface ApiClass {
  id: string;
  code: string;
  name: string;
  teacherId: string;
  gradeLevel: string | null;
  section: string | null;
  assignment: ApiAssignment | null;
  packId: string | null;
  packBinding: ApiPackBinding | null;
  packVersion: number | null;
  memberCount: number;
  archived: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

/** `POST /classes` — juanwise-be `createClassSchema`. The code is generated when omitted. */
export interface CreateClassRequest {
  name: string;
  /** "1"–"12". */
  gradeLevel?: string;
  /** Letters and digits only, at most 40. */
  section?: string;
}

export interface ApiClassMember {
  uid: string;
  name: string;
  username: string;
  email: string;
  grade: string | null;
  section: string | null;
  lrn: string | null;
  status: 'active' | 'removed';
  joinedAt: string | null;
}

/* ----------------------------------------------------------------- content */

/**
 * One picture available to a category's jigsaw activities. Which activity plays
 * it is decided by `ApiCategory.jigsawSlots`, not by its position here.
 */
export interface ApiJigsawItem {
  id: string;
  title: string;
  imageUrl: string;
  definition_en: string | null;
  definition_tl: string | null;
  context_en: string | null;
  context_tl: string | null;
}

/** `id` is omitted for a picture the server has not stored yet. */
export type JigsawItemInput = Omit<ApiJigsawItem, 'id'> & { id?: string };

/** The three cuts the game can lay out: 2×3, 3×3 and 3×4. */
export type ApiJigsawPieceCount = 6 | 9 | 12 | 24;

export interface ApiCategory {
  key: ApiCategoryKey;
  label: string;
  color: string | null;
  /** The jigsaw picture. `null` means the game falls back to its bundled one. */
  imageUrl: string | null;
  context_en: string | null;
  context_tl: string | null;
  /** One-line summary shown with the completed puzzle. */
  definition_en: string | null;
  definition_tl: string | null;
  /** Pictures available to this category's jigsaw activities. */
  jigsaws: ApiJigsawItem[];
  /**
   * Which picture each activity plays, keyed `"{level}_{activityNum}"`. An
   * activity with no entry falls back to `imageUrl` above.
   */
  jigsawSlots: Record<string, string>;
  /**
   * How many pieces each activity is cut into, keyed the same way. An activity
   * with no entry plays the game's default ramp — activities 1–2 are 6 pieces,
   * 3–4 are 9, 5–6 are 12.
   */
  jigsawPieces: Record<string, ApiJigsawPieceCount>;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface UpdateCategoryRequest {
  label?: string;
  color?: string | null;
  imageUrl?: string | null;
  context_en?: string | null;
  context_tl?: string | null;
  definition_en?: string | null;
  definition_tl?: string | null;
}

export interface ApiQuestion {
  /** `{category}_{level}_{activityNum}` */
  id: string;
  category: ApiCategoryKey;
  level: number;
  activityNum: number;
  type: ApiQuestionType;
  question: string;
  hint: string | null;
  explanation: string | null;
  /**
   * Longer write-up shown on the game's mini-lessons screen after the activity.
   * Null on any question stored before mini-lessons existed, which the game
   * falls back to `explanation` for.
   */
  miniLesson: string | null;
  /**
   * Picture shown beside the mini-lesson in the game. Null on any question
   * stored before the field existed, and on any nobody has illustrated — the
   * game then falls back to the category image.
   */
  miniLessonImageUrl: string | null;
  choices: string[] | null;
  /** multiple-choice and identification — the single primary answer. */
  correctAnswer: string | null;
  answerPool: string[] | null;
  requiredAnswers: number | null;
  /**
   * identification only — extra spellings graded as correct alongside
   * `correctAnswer`. Null on any document written before identification
   * existed, which reads as "no alternatives".
   */
  acceptedAnswers: string[] | null;
  /**
   * The English version. The top-level text and answers above are the Tagalog
   * version — they predate English and stored content was not migrated — so
   * this is null on any document written before English versions existed.
   */
  en: ApiQuestionEn | null;
  /** `false` when this is the seeded default rather than an admin edit. */
  isOverride: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

/**
 * The English text and answers of a question. `type`, `requiredAnswers` and the
 * pictures are shared between languages, so they are not repeated here.
 */
export interface ApiQuestionEn {
  question: string;
  hint: string | null;
  explanation: string | null;
  miniLesson: string | null;
  /** multiple-choice only */
  choices: string[] | null;
  /** multiple-choice and identification */
  correctAnswer: string | null;
  /** enumeration only */
  answerPool: string[] | null;
  /** identification only */
  acceptedAnswers: string[] | null;
}

/** The text every language's version of a question carries, whatever its type. */
interface UpsertQuestionEnCommon {
  question: string;
  hint?: string | null;
  explanation?: string | null;
  miniLesson?: string | null;
}

/*
 * `en` is required on every save — the backend rejects a question without an
 * English version — and holds the same per-type rules as the Tagalog fields.
 */
export type UpsertQuestionRequest =
  | {
      type: 'multiple-choice';
      question: string;
      hint?: string | null;
      explanation?: string | null;
      miniLesson?: string | null;
      miniLessonImageUrl?: string | null;
      choices: string[];
      correctAnswer: string;
      en: UpsertQuestionEnCommon & { choices: string[]; correctAnswer: string };
    }
  | {
      type: 'enumeration';
      question: string;
      hint?: string | null;
      explanation?: string | null;
      miniLesson?: string | null;
      miniLessonImageUrl?: string | null;
      /** At least 10 entries — enforced server-side. */
      answerPool: string[];
      requiredAnswers: number;
      /** `requiredAnswers` is shared, so this pool must be at least that big too. */
      en: UpsertQuestionEnCommon & { answerPool: string[] };
    }
  | {
      type: 'identification';
      question: string;
      hint?: string | null;
      explanation?: string | null;
      miniLesson?: string | null;
      miniLessonImageUrl?: string | null;
      /** The primary answer. Required. */
      correctAnswer: string;
      /**
       * Alternatives only, never the primary answer again. At most 20, each at
       * most 200 characters, all distinct from one another and from
       * `correctAnswer` after trim/collapse/lowercase — enforced server-side.
       */
      acceptedAnswers?: string[];
      en: UpsertQuestionEnCommon & { correctAnswer: string; acceptedAnswers?: string[] };
    };

export interface ApiContentSettings {
  showMiniLesson: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

/* --------------------------------------------------------------------- packs */

export type ApiPackStatus = 'draft' | 'published' | 'archived';
export type ApiPackBinding = 'linked' | 'copied';

export interface ApiPack {
  id: string;
  name: string;
  ownerUid: string;
  origin: 'system' | 'teacher';
  forkedFrom: string | null;
  status: ApiPackStatus;
  version: number;
  publishedAt: string | null;
  showMiniLesson: boolean;
  classCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface CreatePackRequest {
  name: string;
}

export interface PatchPackRequest {
  name?: string;
  showMiniLesson?: boolean;
}

export interface AssignPackRequest {
  packId: string;
  mode: 'link' | 'copy';
}

/* --------------------------------------------------------------- analytics */

/**
 * Which ranking a leaderboard uses (juanwise-be `LEADERBOARD_BOARDS`, items 6–8
 * of Adjustment 3). `points`: points, then less total time, then fewer failed
 * attempts. `time`: lowest average time per completed activity, then more
 * points, then fewer failed attempts.
 */
export type ApiLeaderboardBoard = 'points' | 'time';

export interface ApiStudentSummary {
  uid: string;
  studentName: string;
  totalPoints: number;
  totalTimeSec: number;
  activitiesCompleted: number;
  /**
   * Failed or timed-out attempts, retries included. Optional because an API
   * from before the ranking change (juanwise-be PR #11) does not send it.
   */
  failedAttempts?: number;
  /** Average seconds per completed activity; null with nothing completed. Same caveat. */
  avgTimeSec?: number | null;
  goldMedals: number;
  silverMedals: number;
  bronzeMedals: number;
  trophy: ApiTrophy;
  pace: ApiPace;
  completionPct: number;
}

/** `rank` is shared by fully tied players (1, 1, 3) on the current API. */
export type ApiRankedStudent = ApiStudentSummary & { rank: number };

export interface ApiLeaderboard {
  classId: string;
  /** Absent on an API from before the ranking change. */
  board?: ApiLeaderboardBoard;
  items: ApiRankedStudent[];
  maxPoints: number;
  maxTimeSec: number;
}

/** `GET /analytics/leaderboard/guests` — no class, so no `classId`. */
export interface ApiGuestLeaderboard {
  board?: ApiLeaderboardBoard;
  items: ApiRankedStudent[];
  maxPoints: number;
  maxTimeSec: number;
}

/** `GET /analytics/progression` — juanwise-be `StudentProgression`. */
export interface ApiStudentProgression {
  uid: string;
  studentName: string;
  activitiesCompleted: number;
  totalActivities: number;
  levelsCompleted: number;
  currentLevel: number;
  totalPoints: number;
  totalTimeSec: number;
  percent: number;
  trophy: ApiTrophy;
  pace: ApiPace;
}

export interface ApiClassProgression {
  classId: string;
  items: ApiStudentProgression[];
}

export interface AnalyticsFilter {
  category?: ApiCategoryKey;
  activityType?: ApiActivityType;
  level?: number;
}

/* ------------------------------------------------------------------- media */

export interface UploadUrlRequest {
  purpose: 'profile-photo' | 'category-image' | 'question-image';
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  categoryKey?: string;
}

export interface UploadUrlResponse {
  uploadUrl: string;
  publicUrl: string;
  objectPath: string;
  expiresAt: string;
  /**
   * Must be sent on the PUT — they were signed, so omitting one invalidates the
   * signature. Carries `x-goog-acl`, which is what makes `publicUrl` readable.
   */
  requiredHeaders: Record<string, string>;
}
