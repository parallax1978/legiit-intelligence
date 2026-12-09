export type ResearchObjectiveType =
  | "discover_viral"
  | "controversy_analysis"
  | "pain_points"
  | "emerging_trends"
  | "content_hooks"
  | "unknown_creators"
  | "content_opportunities"
  | "content_generation"
  | "follow_up_deep_dive"
  | "general_intelligence";

export type ReportSectionKey =
  | "key_discoveries"
  | "emerging_topics"
  | "recurring_narratives"
  | "winning_hooks"
  | "controversial_opinions"
  | "audience_frustrations"
  | "frequent_questions"
  | "successful_formats"
  | "notable_creators"
  | "performance_evidence"
  | "content_opportunities"
  | "original_content";

export interface UserBusinessContext {
  businessDescription?: string;
  targetAudience?: string;
  nicheInterests?: string;
  contentObjectives?: string;
}

export interface ResearchIntentPlan {
  objectiveType: ResearchObjectiveType;
  coreSubject: string;
  subtopics: string[];
  entities: string[];
  strictInclusionCriteria: string;
  explicitExclusionCriteria: string;
  initialQueries: string[];
  dbSearchKeywords: string[];
  targetSections: ReportSectionKey[];
  needsFreshLiveSearch: boolean;
  preferUnknownCreators: boolean;
  requestedOriginalContentCount: number;
  requestedTargetPlatform: string | null;
  strategySummary: string;
}

export interface CandidateSourcePost {
  externalId: string;
  authorUsername: string;
  authorDisplayName: string | null;
  authorBio: string | null;
  authorFollowersCount: number | null;
  text: string;
  publishedAt: string;
  canonicalUrl: string;
  contentFormat: string;
  postType: string;
  impressions: number | null;
  likes: number | null;
  replies: number | null;
  reposts: number | null;
  quotes: number | null;
  bookmarks: number | null;
  engagementTotal: number | null;
  outlierScore: number | null;
  metricsObservedAt?: string;
  origin: "database_reused" | "live_x_search";
  queryOrigin: string;
  citationUrl?: string;
}

export interface RelevanceEvaluatedPost extends CandidateSourcePost {
  relevanceLevel: "central" | "supporting" | "tangential" | "irrelevant";
  relevanceScore: number;
  satisfiesObjective: boolean;
  relevanceReason: string;
  performanceQualification?: PerformanceQualification;
}

export type PerformanceMetric = "views" | "likes" | "reposts";

interface PerformanceObservationProof {
  version: 1;
  metric: PerformanceMetric;
  value: number;
  observedAt: string;
  floor: number;
  authorUsername: string;
  authorVerification: "named_citation" | "handle_scoped_timeline" | "exact_id_named_citation" | "exact_id_corroborated";
  authorCitationUrl?: string;
  authorCorroboration?: { nativePostsFetched: number; matchedTextChars: number };
  postId: string;
  followerObservation?: { method: "native_profile_lookup"; observedAt: string };
}

export type PerformanceQualification = PerformanceObservationProof & (
  | {
      method: "creator_baseline";
      followers: number | null;
      comparator: {
        median: number;
        multiple: number;
        sampleSize: number;
        sourceUrls: string[];
        minAgeHours: number;
        maxAgeHours: number;
      };
    }
  | {
      method: "absolute_threshold";
      followers: number;
      comparator?: never;
    }
);

export interface QualifiedPerformanceSource extends RelevanceEvaluatedPost {
  performanceQualification: PerformanceQualification;
}

export interface SearchRoundLog {
  round: number;
  query: string;
  purpose: "initial" | "refinement" | "creator_deep_dive";
  fetchedCount: number;
  acceptedCount: number;
  rejectedCount: number;
  refinementReason?: string;
  costUsd: number;
  outcome?: "completed" | "failed" | "deduplicated";
}

export interface ContentOpportunity {
  proposedTopic: string;
  intendedAudience: string;
  suggestedHook: string;
  recommendedFormat: string;
  whyOpportunityExists: string;
  supportingResearch: string;
  lifecycleStage: "emerging" | "established" | "declining";
  supportingSourceUrls: string[];
}

export interface GeneratedContentPiece {
  platform: string;
  format: string;
  title: string;
  hook: string;
  body: string;
  whyItFitsResearch: string;
  inspiredBySourceUrls: string[];
}

export interface AdaptiveIntelligenceReport {
  evidenceStatus?: "grounded" | "insufficient" | "unavailable";
  evidenceNote?: string;
  headline: string;
  executiveSummary: string;
  factVsAiNotice: string;
  keyDiscoveries: Array<{
    finding: string;
    observedEvidence: string;
    aiInterpretation: string;
    sourceUrls: string[];
  }>;
  emergingTopics?: Array<{
    topic: string;
    momentumSignal: string;
    whyNow: string;
    sourceUrls: string[];
  }>;
  recurringNarratives?: Array<{
    theme: string;
    independentAuthors: string[];
    patternSummary: string;
    sourceUrls: string[];
  }>;
  winningHooks?: Array<{
    hookPattern: string;
    exampleAngle: string;
    whyItWorks: string;
    sourceUrls: string[];
  }>;
  controversialOpinions?: Array<{
    debate: string;
    dominantViewpoint: string;
    contrarianViewpoint: string;
    whyItSparksDebate: string;
    sourceUrls: string[];
  }>;
  audienceFrustrations?: Array<{
    frustration: string;
    whoFeelsIt: string;
    evidenceSummary: string;
    sourceUrls: string[];
  }>;
  frequentQuestions?: Array<{
    question: string;
    context: string;
    sourceUrls: string[];
  }>;
  successfulFormats?: Array<{
    format: string;
    whyEffective: string;
    sourceUrls: string[];
  }>;
  notableCreators?: Array<{
    username: string;
    displayName: string | null;
    followersCount: number | null;
    isLesserKnown: boolean;
    whyNotable: string;
    profileUrl: string;
  }>;
  performanceEvidence?: {
    observedHighlights: string[];
    unavailableMetricsNote: string;
    whyContentPerformedAiAssessment: string;
  };
  contentOpportunities: ContentOpportunity[];
  originalContentIdeas?: GeneratedContentPiece[];
  followUpSuggestions: string[];
  futureResearchLeads: string[];
}

export interface ResearchTurnResult {
  sessionId: string;
  shareSlug: string;
  turnId: string;
  turnIndex: number;
  userPrompt: string;
  intentPlan: ResearchIntentPlan;
  searchRounds: SearchRoundLog[];
  report: AdaptiveIntelligenceReport;
  verifiedSources: RelevanceEvaluatedPost[];
  discoveredCreators: Array<{
    username: string;
    displayName: string | null;
    followersCount: number | null;
    profileUrl: string;
    isNewToDatabase: boolean;
  }>;
  reusedDbCount: number;
  liveFetchedCount: number;
  rejectedIrrelevantCount: number;
  refinedSearchPerformed: boolean;
  modelUsed: string;
  xaiCostUsd: number;
  durationMs: number;
  createdAt: string;
  servedFromCache?: boolean;
}

export interface IntelligenceBriefingRecord {
  id: string;
  briefing_type:
    | "trending_now"
    | "emerging_topics"
    | "content_opportunities"
    | "recurring_hooks"
    | "controversial_discussions"
    | "personalized";
  topic_slug: string | null;
  title: string;
  executive_summary: string;
  structured_findings: Record<string, unknown>;
  supporting_sources: Array<{
    authorUsername: string;
    canonicalUrl: string;
    excerpt: string;
    impressions: number | null;
    likes: number | null;
    reposts?: number | null;
    publishedAt: string;
    metricsObservedAt?: string;
    citationUrl?: string;
    performanceQualification?: PerformanceQualification;
  }>;
  confidence_note: string;
  generated_at: string;
}
