import { describe, expect, test } from "bun:test";

import {
  createAdoptionApplicationSchema,
  photoCategorySchema,
  storedAdoptionApplicationSchema,
  toAdoptionApplicationSummaryInsert,
  toDetailInsert,
  toPreferenceInserts,
  toVisitPreferenceInsert,
  validatePhotoDescriptor,
} from "./schemas";

import { jointAdoptionAnimalIds } from "./jointAdoption";

const expandedAdoptionApplicationSchema = createAdoptionApplicationSchema(
  () => new Date("2026-07-01T00:00:00Z"),
);

const applicationId = "99999999-aaaa-4bbb-8ccc-dddddddddddd";
const catId = "77777777-8888-4333-8444-555555555555";
const dogId = "66666666-8888-4333-8444-555555555555";

function validPayload(overrides: Record<string, unknown> = {}) {
  return {
    language: "zh-HK",
    animalPreferences: [
      { rank: 1, animalId: catId, animalName: "Mochi", animalType: "cat" },
      { rank: 2, animalId: dogId, animalName: "Lucky", animalType: "dog" },
    ],
    contact: {
      applicantName: "Ada",
      phone: "9123 4567",
      email: "ada@example.com",
      address: "HK Island",
      preferredContactMethod: "whatsapp",
      householdSize: 3,
    },
    home: {
      housingType: "私人樓宇",
      landlordRestrictions: "No pet restrictions",
      windowDoorSafety: "All windows have mesh",
      indoorSpaceNotes: "Quiet living room",
      homeModificationsPossible: true,
    },
    readiness: {
      currentPets: "None",
      petCareExperience: "Grew up with cats",
      householdAgreement: "yes",
      dailySchedule: "Home evenings and weekends",
      monthlyBudgetHkd: 1200,
      emergencyCarePlan: "Nearby 24-hour vet",
      reason: "I can provide a safe and stable home.",
    },
    visit: {
      dateRangeStart: "2026-07-10",
      dateRangeEnd: "2026-07-24",
      dogTimeWindows: ["weekend_afternoon"],
      catTimeWindows: ["weekday_evening", "weekend_afternoon"],
      notes: "WhatsApp before visiting",
    },
    terms: {
      agreed: true,
      version: "adoption-terms-2026-07",
    },
    sourceMetadata: {
      shortlistSource: "animal_listing",
    },
    ...overrides,
  };
}

describe("expandedAdoptionApplicationSchema", () => {
  test("accepts its normalized payload on submission when optional text is blank", () => {
    const ordinary = validPayload();
    const parsed = expandedAdoptionApplicationSchema.parse({
      ...ordinary,
      home: { ...ordinary.home, indoorSpaceNotes: "" },
      readiness: { ...ordinary.readiness, currentPets: undefined, petCareExperience: "   " },
      visit: { ...ordinary.visit, notes: null },
    });
    expect(parsed.home.indoorSpaceNotes).toBeNull();
    expect(parsed.readiness.currentPets).toBeNull();
    expect(parsed.readiness.petCareExperience).toBeNull();
    expect(parsed.visit.notes).toBeNull();
    expect(expandedAdoptionApplicationSchema.parse(parsed)).toEqual(parsed);
    expect(
      expandedAdoptionApplicationSchema.safeParse({
        ...parsed,
        visit: { ...parsed.visit, notes: 7 },
      }).success,
    ).toBe(false);
  });
  test("validates dialable numbers and preserves local and international formatting", () => {
    const base = validPayload();
    const withPhone = (phone: string) =>
      expandedAdoptionApplicationSchema.safeParse({
        ...base,
        contact: { ...base.contact, phone },
      });
    for (const phone of ["9123 4567", "+852 9123 4567", "+1 (415) 555-0182"]) {
      expect(withPhone(phone).data?.contact.phone).toBe(phone);
    }
    for (const phone of ["ABCDEFGH", "1234-abcd", "(123) 4567", "12345678+9", "1234567890123456"]) {
      expect(withPhone(phone).success).toBe(false);
    }
  });

  test("rejects an expired or reversed range before consent and accepts today in HK", () => {
    const base = validPayload();
    const schema = createAdoptionApplicationSchema(() => new Date("2026-07-01T16:00:00Z"));
    for (const [start, end] of [
      ["2026-06-30", "2026-07-01"],
      ["2026-07-03", "2026-07-02"],
    ]) {
      const result = schema.safeParse({
        ...base,
        terms: { agreed: false },
        visit: {
          ...base.visit,
          dateRangeStart: start,
          dateRangeEnd: end,
        },
      });
      expect(result.error?.issues.map((issue) => issue.path.join("."))).toContain(
        "visit.dateRangeEnd",
      );
    }
    const sameDay = {
      ...base,
      visit: { ...base.visit, dateRangeStart: "2026-07-02", dateRangeEnd: "2026-07-02" },
    };
    expect(schema.safeParse(sameDay).success).toBe(true);
  });

  test("accepts the full guided adoption payload", () => {
    const parsed = expandedAdoptionApplicationSchema.parse(validPayload());
    expect(parsed.animalPreferences.map((animal) => animal.rank)).toEqual([1, 2]);
    expect(parsed.contact.email).toBe("ada@example.com");
  });

  test("requires explicit joint confirmation and persists both cats as one application", () => {
    const pair = jointAdoptionAnimalIds.map((animalId, index) => ({
      rank: index + 1,
      animalId,
      animalName: ["追月", "追星"][index],
      animalType: "cat",
    }));
    const input = validPayload({
      visit: { ...validPayload().visit, dogTimeWindows: [] },
      animalPreferences: pair,
      jointAdoption: { animalIds: jointAdoptionAnimalIds },
    });
    const parsed = expandedAdoptionApplicationSchema.parse(input);
    expect(toDetailInsert(applicationId, parsed).questionnaire.jointAdoption?.animalIds).toEqual([
      ...jointAdoptionAnimalIds,
    ]);
    expect(toAdoptionApplicationSummaryInsert(parsed)).toMatchObject({
      animal_id: null,
      animal_name: "追月、追星",
    });
    expect(toPreferenceInserts(applicationId, parsed).map((row) => row.animal_id)).toEqual([
      ...jointAdoptionAnimalIds,
    ]);
    for (const incompatible of [
      { ...input, jointAdoption: undefined },
      { ...input, animalPreferences: pair.slice(0, 1) },
      { ...input, animalPreferences: [...pair, { ...pair[0], animalId: catId, rank: 3 }] },
      { ...input, animalPreferences: [pair[0], { ...pair[1], animalType: "dog" }] },
    ]) {
      expect(expandedAdoptionApplicationSchema.safeParse(incompatible).success).toBe(false);
    }
  });

  test("rejects duplicate ranks and more than three animal preferences", () => {
    expect(() =>
      expandedAdoptionApplicationSchema.parse(
        validPayload({
          animalPreferences: [
            { rank: 1, animalId: catId, animalName: "Mochi", animalType: "cat" },
            { rank: 1, animalId: dogId, animalName: "Lucky", animalType: "dog" },
          ],
        }),
      ),
    ).toThrow("Animal preference ranks must be unique");

    expect(() =>
      expandedAdoptionApplicationSchema.parse(
        validPayload({
          animalPreferences: [
            { rank: 1, animalId: catId, animalName: "Mochi", animalType: "cat" },
            { rank: 2, animalId: dogId, animalName: "Lucky", animalType: "dog" },
            {
              rank: 3,
              animalId: "55555555-8888-4333-8444-555555555555",
              animalName: "B",
              animalType: "cat",
            },
            {
              rank: 4,
              animalId: "44444444-8888-4333-8444-555555555555",
              animalName: "C",
              animalType: "dog",
            },
          ],
        }),
      ),
    ).toThrow();
  });

  test("rejects sponsorship animals and invalid visit ranges in Phase 1", () => {
    expect(() =>
      expandedAdoptionApplicationSchema.parse(
        validPayload({
          animalPreferences: [
            { rank: 1, animalId: catId, animalName: "Sponsor Cat", animalType: "sponsor" },
          ],
        }),
      ),
    ).toThrow();

    expect(() =>
      expandedAdoptionApplicationSchema.parse(
        validPayload({
          visit: {
            dateRangeStart: "2026-08-10",
            dateRangeEnd: "2026-08-01",
            dogTimeWindows: ["weekend_afternoon"],
            catTimeWindows: ["weekday_evening"],
            notes: "",
          },
        }),
      ),
    ).toThrow("Visit end date must be on or after the start date");
  });

  test("validates grouped windows for every selected species", () => {
    const dogOnly = validPayload({
      animalPreferences: [{ rank: 1, animalId: dogId, animalName: "Lucky", animalType: "dog" }],
      visit: {
        dateRangeStart: "2026-07-10",
        dateRangeEnd: "2026-07-24",
        dogTimeWindows: ["weekday_afternoon"],
        catTimeWindows: [],
        notes: "",
      },
    });
    expect(expandedAdoptionApplicationSchema.parse(dogOnly).visit).toMatchObject({
      dogTimeWindows: ["weekday_afternoon"],
      catTimeWindows: [],
    });

    expect(() =>
      expandedAdoptionApplicationSchema.parse({
        ...dogOnly,
        visit: { ...dogOnly.visit, dogTimeWindows: [], catTimeWindows: ["weekday_morning"] },
      }),
    ).toThrow();

    expect(() =>
      expandedAdoptionApplicationSchema.parse({
        ...dogOnly,
        visit: { ...dogOnly.visit, dogTimeWindows: ["weekday_morning"] },
      }),
    ).toThrow();

    const catOnly = validPayload({
      animalPreferences: [{ rank: 1, animalId: catId, animalName: "Mochi", animalType: "cat" }],
      visit: {
        dateRangeStart: "2026-07-10",
        dateRangeEnd: "2026-07-24",
        dogTimeWindows: [],
        catTimeWindows: ["weekday_afternoon"],
        notes: "",
      },
    });
    expect(expandedAdoptionApplicationSchema.parse(catOnly).visit.catTimeWindows).toEqual([
      "weekday_afternoon",
    ]);
  });

  test("requires current contact, home, consent, and cat visit answers", () => {
    const base = validPayload();
    expect(
      expandedAdoptionApplicationSchema.safeParse({
        ...base,
        contact: { ...base.contact, preferredContactMethod: "email" },
      }).success,
    ).toBe(false);
    expect(
      expandedAdoptionApplicationSchema.safeParse({
        ...base,
        home: { ...base.home, landlordRestrictions: "" },
      }).success,
    ).toBe(false);
    expect(
      expandedAdoptionApplicationSchema.safeParse({
        ...base,
        home: { ...base.home, homeModificationsPossible: null },
      }).success,
    ).toBe(false);
    expect(
      expandedAdoptionApplicationSchema.safeParse({
        ...base,
        readiness: { ...base.readiness, householdAgreement: "Everyone agrees" },
      }).success,
    ).toBe(false);
    expect(
      expandedAdoptionApplicationSchema.safeParse({
        ...base,
        readiness: { ...base.readiness, householdAgreement: "no" },
      }).success,
    ).toBe(true);
    for (const retired of ["weekday_morning", "weekend_morning"])
      expect(
        expandedAdoptionApplicationSchema.safeParse({
          ...base,
          visit: { ...base.visit, catTimeWindows: [retired] },
        }).success,
      ).toBe(false);
  });

  test("maps payloads into compatibility and detail inserts", () => {
    const parsed = expandedAdoptionApplicationSchema.parse(validPayload());

    expect(toAdoptionApplicationSummaryInsert(parsed)).toEqual({
      animal_id: catId,
      animal_name: "Mochi",
      animal_type: "cat",
      applicant_name: "Ada",
      phone: "9123 4567",
      email: "ada@example.com",
      address: "HK Island",
      housing_type: "私人樓宇",
      family_size: 3,
      existing_pets: "None",
      reason: "I can provide a safe and stable home.",
    });

    expect(toDetailInsert(applicationId, parsed)).toMatchObject({
      public_application_id: applicationId,
      language: "zh-HK",
      preferred_contact_method: "whatsapp",
      household_size: 3,
      terms_version: "adoption-terms-2026-07",
    });

    expect(toPreferenceInserts(applicationId, parsed)).toHaveLength(2);
    expect(toVisitPreferenceInsert(applicationId, parsed)).toMatchObject({
      public_application_id: applicationId,
      date_range_start: "2026-07-10",
      date_range_end: "2026-07-24",
      dog_time_windows: ["weekend_afternoon"],
      cat_time_windows: ["weekday_evening", "weekend_afternoon"],
      preferred_time_windows: ["weekday_evening", "weekend_afternoon"],
    });
  });
});

describe("photo validation", () => {
  test("accepts known categories and image types under 8MB", () => {
    expect(photoCategorySchema.parse("home")).toBe("home");
    expect(
      validatePhotoDescriptor({
        category: "window",
        fileName: "window.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 1024,
      }),
    ).toEqual({
      category: "window",
      fileName: "window.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 1024,
    });
  });

  test("rejects unsupported files", () => {
    expect(() =>
      validatePhotoDescriptor({
        category: "home",
        fileName: "home.pdf",
        mimeType: "application/pdf",
        sizeBytes: 100,
      }),
    ).toThrow();
    expect(() =>
      validatePhotoDescriptor({
        category: "living",
        fileName: "large.png",
        mimeType: "image/png",
        sizeBytes: 9 * 1024 * 1024,
      }),
    ).toThrow();
  });
});

describe("visitor-facing validation messages", () => {
  const messagesFor = (overrides: Record<string, unknown>) => {
    const result = storedAdoptionApplicationSchema.safeParse(validPayload(overrides));
    expect(result.success).toBe(false);
    return result.success ? [] : result.error.issues.map((issue) => issue.message);
  };

  const withContact = (patch: Record<string, unknown>) => ({
    contact: { ...validPayload().contact, ...patch },
  });
  const withHome = (patch: Record<string, unknown>) => ({
    home: { ...validPayload().home, ...patch },
  });
  const withReadiness = (patch: Record<string, unknown>) => ({
    readiness: { ...validPayload().readiness, ...patch },
  });

  const cases: Array<[string, Record<string, unknown>, string]> = [
    ["applicant name", withContact({ applicantName: " " }), "姓名"],
    ["email", withContact({ email: "not-an-email" }), "電郵"],
    ["address", withContact({ address: "abc" }), "住址"],
    ["household size", withContact({ householdSize: 0 }), "家庭成員"],
    ["building restrictions", withHome({ landlordRestrictions: "" }), "業主"],
    ["window and door safety", withHome({ windowDoorSafety: "" }), "窗門"],
    ["safety modifications", withHome({ homeModificationsPossible: null }), "安全設備"],
    ["household agreement", withReadiness({ householdAgreement: "maybe" }), "家庭成員是否同意"],
    ["daily routine", withReadiness({ dailySchedule: "" }), "日常"],
    ["emergency plan", withReadiness({ emergencyCarePlan: "" }), "突發"],
    ["reason", withReadiness({ reason: "too short" }), "領養原因"],
    ["animal selection", { animalPreferences: [] }, "至少選擇"],
  ];

  for (const [label, overrides, expected] of cases) {
    test(`explains the ${label} requirement in Chinese and English`, () => {
      const matching = messagesFor(overrides).find((message) => message.includes(expected));
      expect(matching).toBeDefined();
      expect(matching).toContain(" / ");
      expect(matching).not.toMatch(
        /^(Too small|Too big|Invalid input|Invalid email|Invalid option)/,
      );
    });
  }

  test("asks for a visit window when a selected species has none", () => {
    const base = validPayload();
    const matching = messagesFor({
      animalPreferences: [base.animalPreferences[0]],
      visit: { ...base.visit, catTimeWindows: [] },
    }).find((message) => message.includes("探望時段"));
    expect(matching).toBeDefined();
    expect(matching).toContain(" / ");
  });
});
