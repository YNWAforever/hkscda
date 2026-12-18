import type { ConsentStatus } from "../crm/types";
import type { Animal, AnimalStatus, AnimalType } from "../../types/animal";

export type CoordinatorStatusCategory =
  | "adoption_case"
  | "animal_lifecycle"
  | "match"
  | "followup"
  | "final_outcome";

export type CoordinatorStatus = {
  id: string;
  category: CoordinatorStatusCategory;
  key: string;
  labelZh: string;
  labelEn: string;
  sortOrder: number;
  color: string;
  isActive: boolean;
  isSystem: boolean;
  isClosing: boolean;
  isFinal: boolean;
};

export type CoordinatorTaskPriority = "low" | "normal" | "high" | "urgent";
export type CoordinatorTaskContactChannel =
  | "phone"
  | "whatsapp"
  | "email"
  | "in_person"
  | "internal";

export type CoordinatorTaskCaseLink = {
  id: string;
  applicantName: string;
  animalType: string;
};

export type CoordinatorTaskAdopterLink = {
  id: string;
  supporterId: string | null;
  displayName: string | null;
  isBlacklisted: boolean;
};

export type CoordinatorTaskAnimalLink = {
  id: string;
  name: string;
  nameEn: string | null;
  type: string;
  status: string;
};

export type CoordinatorTask = {
  id: string;
  title: string;
  status: CoordinatorStatus;
  taskType: string;
  priority: CoordinatorTaskPriority;
  dueAt: string | null;
  scheduledAt: string | null;
  completedAt: string | null;
  assignedTo: string | null;
  volunteer: string | null;
  contactChannel: CoordinatorTaskContactChannel | null;
  outcome: string | null;
  nextStepAt: string | null;
  remarks: string | null;
  hasWindowNet: boolean | null;
  environment: string | null;
  score: string | null;
  createdAt: string;
  updatedAt: string;
  adoptionCase: CoordinatorTaskCaseLink | null;
  adopterProfile: CoordinatorTaskAdopterLink | null;
  animal: CoordinatorTaskAnimalLink | null;
};

export type AdoptionCaseSummary = {
  id: string;
  assignedTo?: string | null;
  applicantName: string;
  applicantPhone: string;
  applicantEmail: string | null;
  animalType: string;
  requestedAnimalName: string | null;
  status: CoordinatorStatus;
  createdAt: string;
  closedAt: string | null;
};

export type AnimalInternalProfile = {
  animal_id: string;
  internal_code: string | null;
  arrival_date: string | null;
  arrival_source_id: string | null;
  current_position_id: string | null;
  cage: string | null;
  has_chip: boolean | null;
  chip_remarks: string | null;
  is_desexed: boolean | null;
  desexed_at: string | null;
  desex_remarks: string | null;
  is_adoptable: boolean;
  is_inside_support_pool: boolean;
  adopted_at: string | null;
  deceased_at: string | null;
  internal_remarks: string | null;
};

export type AnimalPositionSummary = {
  id: string;
  name: string;
  type: string;
};

export type ArrivalSourceSummary = {
  id: string;
  name_zh: string;
  name_en: string | null;
};

export type MatchableAnimalOption = {
  id: string;
  name: string;
  name_en: string | null;
  type: string;
  status: string;
};

export type AnimalPositionRecord = AnimalPositionSummary & {
  for_cat: boolean;
  for_dog: boolean;
  address: string | null;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  is_active: boolean;
};

export type ArrivalSourceRecord = ArrivalSourceSummary & { is_active: boolean };

export type CoordinatorReferenceResult<T> = { ok: true; data: T } | { ok: false; error: string };

export type CoordinatorReferenceData = {
  positions: CoordinatorReferenceResult<AnimalPositionRecord[]>;
  arrivalSources: CoordinatorReferenceResult<ArrivalSourceRecord[]>;
  statuses: CoordinatorReferenceResult<CoordinatorStatus[]>;
};

export type AnimalPipelineRow = Pick<
  Animal,
  "id" | "type" | "name" | "name_en" | "gender" | "age" | "status" | "image_url" | "code"
> & {
  created_at: string | null;
  updated_at: string | null;
  profile: AnimalInternalProfile;
  currentPosition: AnimalPositionSummary | null;
  arrivalSource: ArrivalSourceSummary | null;
};

export type AnimalPipelineSearch = {
  q?: string;
  animalId?: string;
  status: AnimalStatus | "all";
  type: AnimalType | "all";
  adoptable: "all" | "adoptable" | "not_adoptable";
  supportPool: "all" | "inside" | "outside";
  positionId: string;
  page: number;
  pageSize: number;
};

export type AnimalPipelineListResult = {
  animals: AnimalPipelineRow[];
  total: number;
  page: number;
  pageSize: number;
};

export type PublicAdoptionAnimalPreference = {
  id: string;
  rank: number;
  animalId: string | null;
  animalNameSnapshot: string;
  animalTypeSnapshot: "cat" | "dog";
};

export type PublicAdoptionVisitPreference = {
  dateRangeStart: string;
  dateRangeEnd: string;
  preferredTimeWindows: string[];
  notes: string | null;
};

export type PublicAdoptionPhoto = {
  id: string;
  publicApplicationId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  photoCategory: "home" | "window" | "living";
  uploadedAt: string;
};

export type PublicAdoptionDetail = {
  language: "zh-HK" | "en";
  preferredContactMethod: "phone" | "whatsapp" | "email";
  termsVersion: string;
  questionnaire: Record<string, unknown>;
  animalPreferences: PublicAdoptionAnimalPreference[];
  visitPreference: PublicAdoptionVisitPreference | null;
  photos: PublicAdoptionPhoto[];
  statusToken: {
    expiresAt: string;
    revokedAt: string | null;
    lastViewedAt: string | null;
  } | null;
};

export type AdoptionIntakeLane =
  | "new_adoption_application"
  | "visit_followup"
  | "photos_to_review"
  | "needs_followup";

export type AdoptionIntakeUrgency = "normal" | "high" | "overdue";

export type AdoptionIntakeItem = {
  id: string;
  publicApplicationId: string;
  adoptionCaseId: string | null;
  lane: AdoptionIntakeLane;
  urgency: AdoptionIntakeUrgency;
  dueAt: string;
  createdAt: string;
  resolvedAt: string | null;
  summary: {
    applicantName?: string;
    animalName?: string;
    jointAdoption?: { animalIds: readonly [string, string] };
    rankedAnimals?: Array<{
      rank: number;
      animalId?: string;
      animalName: string;
      animalType: string;
    }>;
    visit?: Record<string, unknown>;
    photoCount?: number;
  };
};

export type AdoptionCaseDetail = AdoptionCaseSummary & {
  applicantAddress: string | null;
  housingType: string | null;
  familySize: number | null;
  existingPets: string | null;
  reason: string | null;
  supporterId: string | null;
  adopterProfileId: string | null;
  assessment: Record<string, unknown>;
  /** Increments on each audited assessment save for optimistic UI updates. */
  assessmentRevision?: number;
  preferences: Record<string, unknown>;
  matches: AnimalMatchSummary[];
  followups: AdoptionFollowup[];
  successfulAdoption: SuccessfulAdoption | null;
  successfulAdoptions?: SuccessfulAdoption[];
  publicAdoption: PublicAdoptionDetail | null;
};

export type AnimalMatchSummary = {
  id: string;
  animalId: string;
  animalName: string;
  status: CoordinatorStatus;
  isApproved: boolean;
  notes: string | null;
  /** Increments on each audited match revision. */
  revision?: number;
};

export type AdoptionFollowup = CoordinatorTask;

export type SuccessfulAdoption = {
  id: string;
  caseNumber: string;
  animalId: string;
  animalName?: string | null;
  jointPosition?: number | null;
  supporterId: string;
  adopterProfileId: string;
  adoptionFeeCents: number | null;
  approvalDate: string;
  pickupDate: string | null;
  /** Set when the animal came back (BUG-33); the adoption record stays. */
  returnedAt: string | null;
  returnReason: string | null;
};

export type AdoptionReturnResult = {
  id: string;
  returnedAt: string;
};

export type AdopterCaseHistoryRow = {
  id: string;
  applicantName: string;
  animalType: string;
  status: CoordinatorStatus;
  requestedAnimalName: string | null;
  createdAt: string;
  closedAt: string | null;
};

export type AdopterSuccessfulAdoptionRow = {
  id: string;
  caseNumber: string;
  animalId: string;
  animalName: string | null;
  adoptionFeeCents: number | null;
  approvalDate: string;
  pickupDate: string | null;
  returnedAt?: string | null;
};

export type AdopterLatestCaseSummary = AdopterCaseHistoryRow;

export type AdopterSummary = {
  id: string;
  supporterId: string | null;
  displayName: string;
  email: string | null;
  phone: string | null;
  livingArea: string | null;
  isBlacklisted: boolean;
  openCaseCount: number;
  successfulAdoptionCount: number;
  openTaskCount: number;
  latestCaseAt: string | null;
  latestCase: AdopterLatestCaseSummary | null;
};

export type AdopterDetail = AdopterSummary & {
  nameEnglish: string | null;
  nameChinese: string | null;
  gender: string | null;
  birthday: string | null;
  occupation: string | null;
  facebook: string | null;
  householdSize: string | null;
  monthlyHouseholdIncome: string | null;
  address: string | null;
  floorArea: string | null;
  blacklistReason: string | null;
  emailConsent: ConsentStatus | null;
  whatsappConsent: ConsentStatus | null;
  cases: AdopterCaseHistoryRow[];
  successfulAdoptions: AdopterSuccessfulAdoptionRow[];
  tasks: CoordinatorTask[];
};

export type CoordinatorExportKind =
  | "cases"
  | "adopters"
  | "successful-adoptions"
  | "animals"
  | "tasks";

export type CoordinatorExportResult = {
  csv: string;
  rowCount: number;
  filename: string;
};

export type CoordinatorCaseExportRow = {
  caseId: string;
  applicantName: string;
  applicantPhone: string;
  applicantEmail: string | null;
  status: string;
  animalType: string;
  requestedAnimal: string | null;
  adopterProfileId: string | null;
  supporterId: string | null;
  createdAt: string;
  closedAt: string | null;
};

export type CoordinatorAdopterExportRow = {
  adopterProfileId: string;
  supporterId: string | null;
  displayName: string;
  email: string | null;
  phone: string | null;
  livingArea: string | null;
  isBlacklisted: boolean;
  openCaseCount: number;
  successfulAdoptionCount: number;
  openTaskCount: number;
  latestCaseAt: string | null;
};

export type CoordinatorSuccessfulAdoptionExportRow = {
  successfulAdoptionId: string;
  caseId: string;
  caseNumber: string;
  adopterProfileId: string;
  supporterId: string;
  animalId: string;
  animalName: string | null;
  adoptionFeeCents: number | null;
  approvalDate: string;
  pickupDate: string | null;
  returnedAt: string | null;
};

export type CoordinatorAnimalExportRow = {
  animalId: string;
  type: string;
  name: string;
  nameEn: string | null;
  status: string;
  internalCode: string | null;
  currentPosition: string | null;
  arrivalSource: string | null;
  isAdoptable: boolean;
  isInsideSupportPool: boolean;
  adoptedAt: string | null;
  deceasedAt: string | null;
};

export type CoordinatorTaskExportRow = {
  taskId: string;
  title: string;
  status: string;
  priority: CoordinatorTaskPriority;
  dueAt: string | null;
  completedAt: string | null;
  adoptionCaseId: string | null;
  adopterProfileId: string | null;
  animalId: string | null;
  assignedTo: string | null;
  volunteer: string | null;
  contactChannel: CoordinatorTaskContactChannel | null;
  outcome: string | null;
  remarks: string | null;
};

export type ManualCaseIdentityCandidate = {
  kind: "adopter" | "supporter";
  supporterId: string | null;
  adopterProfileId: string | null;
  displayName: string;
  email: string | null;
  phone: string | null;
  isBlacklisted: boolean;
  latestCaseAt: string | null;
  /** True when email and phone are masked: a supporter who is not an adopter (BUG-37). */
  contactMasked?: boolean;
};

export type ManualCaseIntakeResult = {
  caseId: string;
  supporterId: string;
  adopterProfileId: string;
  taskId: string | null;
};

export type CoordinatorExportAuditRow = {
  id: string;
  actorUserId: string | null;
  actorLabel: string | null;
  action: string;
  kind: CoordinatorExportKind;
  rowCount: number;
  filters: Record<string, unknown>;
  sourceRoute: string | null;
  timestamp: string;
};

export type CoordinatorMonthlySummary = {
  month: string;
  publicIntakeCases: number;
  manualIntakeCases: number;
  successfulAdoptions: number;
  openCases: number;
  overdueTasks: number;
  exportsRun: number;
};
