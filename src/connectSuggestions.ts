// Connects the guard to the database and the settings. The app and `npm run match` both use this, so they
// can't give different answers.
import { CONFIDENCE_THRESHOLD } from "./config/ai.js";
import { PHOTOS_CHECKED, SIMILARITY_THRESHOLD } from "./config/matching.js";
import { SUBJECT_NAMES } from "./config/subjectNames.js";
import type { Database } from "./repositories/database.js";
import { createDecisionRepository } from "./repositories/decisionRepository.js";
import { createEmbeddingRepository } from "./repositories/embeddingRepository.js";
import { createReviewRepository } from "./repositories/reviewRepository.js";
import { createMatchingService } from "./services/matching.js";
import { createMismatchGuard } from "./services/mismatchGuard.js";
import { createSubjectMatcher } from "./services/subjectMatch.js";
import { createSuggestionService, type SuggestionService } from "./services/suggestions.js";

export function connectSuggestions({ prisma }: Pick<Database, "prisma">): SuggestionService {
  const thresholds = { similarity: SIMILARITY_THRESHOLD, confidence: CONFIDENCE_THRESHOLD };
  return createSuggestionService({
    matching: createMatchingService({ embeddings: createEmbeddingRepository(prisma) }),
    guard: createMismatchGuard(thresholds, createSubjectMatcher(SUBJECT_NAMES)),
    decisions: createDecisionRepository(prisma),
    reviews: createReviewRepository(prisma),
    photosChecked: PHOTOS_CHECKED,
  });
}
