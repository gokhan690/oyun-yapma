import {
  type DailyPlanState, type DailyTaskId, type DailyEvent, type EligibilitySnapshot,
  TASK_DEFS, DAILY_TASK_SPEND_BUFFER, DAILY_BONUS_REPUTATION, dailyCompletionBonusAmount,
  selectDailyTasks, createDailyPlanState, sanitizeDailyPlanState, repairPlanForBossMode,
} from './DailyPlan'
import { FIRM_MAXED_INCOME_BONUS, maxUnitsFor, PRODUCERS, UPGRADES, producerCost, isProducerUnlocked, earlyUnlockCost, formatMoney, formatIncomeRate, scaledBaseIncome, ECONOMY_UPGRADE_COST_SCALE, REMOVED_CLICK_UPGRADE_REFUNDS, producerName, type ProducerDef, type UpgradeDef } from './Economy'
import { buildCompanyEconomySnapshot, type CompanyEconomySnapshot, type IncomeFactor, type ProducerIncomeFactors } from './CompanyEconomy'
import { requiredDomainText, fmt } from '../i18n'
import { type MoneyTransaction, type MoneySource, MONEY_TX_LIMIT, moneySourceLabelKey } from './MoneyLedger'
import { PLAYER_RANKS, currentRank, rankProgress, rankName } from './PlayerRank'
import { PRESTIGE_SHOP_ITEMS, PRESTIGE_REMOVED_IDS, PRESTIGE_RETIRED_SHOP_REFUNDS, PASSIVE_BONUS_SHOP_MULT } from './PrestigeShop'
import { LEGACY_IPO_ROUND_INCOME, IPO_LADDER, PRESTIGE_THRESHOLD, calcPrestigePoints, canPrestige, ipoThreshold, ipoRoundPoints, prestigeMultiplier } from './Prestige'
import { ipoRoundUnlocks, type IpoUnlock } from './IpoRounds'
import { modernizeCost } from './TechObsolescence'

/** IPO2 öncesi firma tur şartları (eski kayıt geçişi: o şartı sağlayanlar yeni şarttan muaf). */
const OLD_IPO_FIRM_REQUIREMENTS: Readonly<Record<string, number>> = {
  fuzyon: 1, mars: 1, sovereign_fund: 2, su_monopol: 2, dunya_duzeni: 2, multiverse: 3,
}
import { getActiveSynergies, globalSynergyBonus, producerSynergyBonus } from './Synergies'
import {
  RESEARCH_NODES,
  researchCost,
  researchPassiveBonus,
  researchOfflineBonusMs,
  researchSynergyMultiplier,
  researchEfficiencyBonus,
  researchFootballBonus,
  researchHeatGainReduction,
  researchDepositInterestMult,
  CREDIT_MGMT_SCORE_PER_LEVEL,
} from './Research'
import { EVENT_DEFS, pickRandomEvent, type GameEventDef } from './Events'
import { computeGoldenEventDelay, EVENT_PREVIEW_LEAD_MS, NEAR_MISS_COOLDOWN_MS } from './EventDirector'
import { achievementPayout, checkNewAchievements, type AchievementDef, type AchievementContext } from './Achievements'
import { generateDailyMissions, missionAllowed, type MissionContext, type MissionProgress } from './Missions'
import { managerCost, managerMultiplier, hasManager } from './Managers'
import {
  createStockState,
  tickStockPrice,
  tickMacro,
  buyShares,
  sellShares,
  startMarketEvent,
  liquidatePortfolio,
  portfolioValue,
  totalShares,
  ownedTickerCount,
  migrateLegacyStock,
  migrateStockState,
  STOCK_TICK_MS,
  type StockState,
} from './StockMarket'
import {
  createBankState,
  tickBankInterest,
  projectInterestTick,
  INTEREST_TICK_MS,
  maxLoan,
  netWorth,
  type BankState,
  type IpoPreviewData,
} from './FinanceBank'
import {
  BANKRUPTCY_CASH_GRACE_MS,
  BANKRUPTCY_COOLDOWN_MS, bankruptcyWriteOffRate, bankruptcyCooldownMs,
  BANKRUPTCY_LOAN_NETWORTH_RATIO,
  BANKRUPTCY_DEBT_SERVICE_RATIO,
  BANKRUPTCY_FULL_NETWORTH_FLOOR,
  BANKRUPTCY_RECOVERY_BASE_RATE,
  restoreSeizedBusinesses,
  bankruptcyRestoreFraction,
  restoredUnitsOf,
  type BankruptcyReport,
  seizeBusinesses,
  type SeizedBusiness,
} from './Bankruptcy'
import {
  createSeasonState,
  currentTier,
  rewardForTier,
  hasClaimableSeasonReward,
  seasonWeekKey,
  tierProgress,
  SEASON_MAX_TIER,
  xpForTier,
  isLegacyGameSeasonKey,
  type SeasonState,
  type SeasonTrack,
} from './SeasonPass'
import { rollChestLoot, shouldResetPity, type ChestLootResult } from './ChestLoot'
import {
  createCampaignState,
  currentCampaignStep,
  campaignStepSnapshot,
  hasClaimableCampaignStep,
  chapterById,
  isChapterUnlocked,
  type CampaignState,
} from './Campaign'
import {
  PRESTIGE_TREE_NODES,
  canBuyNode,
  passiveBonus,
  offlineBonusMs,
  producerCostDiscount,
  upgradeCostDiscount,
  managerCostDiscount,
  seasonXpBonus,
  nightBonusExtra,
  dayBonusExtra,
  autoBuyCooldownMs,
  prestigeMultBonus,
  ownedNodeCount,
  heatDecayBonus,
  hasRaidInsurance,
  hasNode,
} from './PrestigeTree'
import { localDayKey, yesterdayLocalKey, calendarWeekKey, setClockFloor, getClockFloor, trustedNow } from './dateUtils'
import { lifeGameDay, gameDay, gameYear, isGameNight, isGameWeekend, MS_PER_GAME_DAY, realSecondsToGameMs, gameCalendarDate } from './GameClock'
import { createCareerState, autoWorkActions, applyCareerAction, applyDailyWage, applyDailyStressRecovery, ensureCareerDay, FIRST_GOAL_TARGET, backgroundDef, careerStressPenalty, dailyCareerWage, careerJobEligibility, isCareerJobId, type CareerState, type CareerActionId, type CareerJobId, type CharacterBackgroundId, type CareerJobChangeResult, type CareerJobEligibility } from './Career'
import { firmLevelIncomeMult, firmLevelUpCost, FIRM_MAX_LEVEL, tierEfficiencyCost, tierEfficiencyMultFor, TIER_EFFICIENCY_MAX_LEVEL, TIER_EFFICIENCY_UNLOCK_EARNED } from './FirmLevels'
import { BINDABLE_CAREER_ACTION_IDS, careerXpToNextLevel } from './Career'
import { firmUpgradeDef, firmUpgradeIncomeBonus, firmUpgradeCost } from './FirmUpgrades'
import { departmentName, createDepartmentState, departmentUpgradeCost, departmentDef, isDepartmentTaskComplete, DEPARTMENTS, DEPARTMENT_MAX_LEVEL, operasyonLegalBonus, finansProducerBonus, pazarlamaGlobalBonus, hukukRaidReduction, argeBonus, aileOfisiInheritanceBonus, lojistikCostReduction, guvenlikRivalReduction, type DepartmentId } from './EmpireDepartments'
import {
  createEmpireState,
  syncEmpireFromProducers,
  tickEmpireDaily,
  empireFootballIncomeMult,
  empirePoliticsCostDiscount,
  empirePoliticsHeatReduction,
  empireDarkProductionMult,
  boostDarkProduction,
  reduceDarkHeat,
  stadiumUpgradeCost,
  leagueUpgradeCost,
  lobbyCost,
  donateCampaign,
  canUpgradeLeague,
  leagueName,
  type EmpireState,
} from './Empire'
import {
  createDynastyState,
  activeDynastyTrait,
  pickChildName,
  randomChildTrait,
  spouseOption,
  spouseProducerBonus,
  traitCostMult,
  traitIllegalMult,
  traitPassiveMult,
  educationXpPerGameDay,
  playerGameAge,
  childAgeYears,
  SUCCESSION_START_AGE,
  PLAYER_START_AGE,
  CHILD_EDUCATION_MAX,
  CHILD_EDUCATION_PATHS,
  heirRoleDef,
  effectiveHeirRoleId,
  childCareerEffects,
  calculateInheritance,
  dynastyGenerationBonus,
  type DynastyState,
  type PlayerGender,
  type ParentingStyle,
  type ChildCareer,
  type ChildEducationPath,
  type HeirRoleId,
  childCareerDef,
  spouseSatisfactionMult,
  heirCareerPassiveBonus,
  pickChildRiskProfile,
  migrateChildRecord,
  type ChildRecord,
} from './Dynasty'
import {
  rollDailyMortality,
  totalDailyMortalityRisk,
  estimatedYearsRemaining,
  mortalityRiskDisplay,
  type MortalityContext,
  type MortalityRiskDisplay,
  type DeathCauseId,
} from './Mortality'
import { FOOTBALL_CLUB_IDS } from './Empire'
import {
  createUndergroundTreeState,
  treeNodeDef,
  treeNodeCost,
  illegalIncomeBonus,
  raidFineReduction,
  raidChanceReduction,
  heatDecayBonus as ugHeatDecayBonus,
  heatGainReduction,
} from './UndergroundTree'
import {
  type ActiveMarketNews,
  newsDef,
  newsDurationMs,
  pickMarketNews,
  type MarketNewsDef,
} from './MarketNews'
import {
  createWeeklyState,
  getWeeklyDef,
  isLegacyGameWeekKey,
  weeklyRewardCash,
  WEEKLY_EARN_MIN,
  type WeeklyEventState,
} from './WeeklyEvent'
import { dailyGoalDayKey, scaledDailyGoalTarget, calcDailyLoginReward, streakMilestoneBonus, DAILY_GOAL_MIN } from './DailyGoal'
import {
  LAWYER_PROTECTION_MS,
  LAUNDER_DURATION_MS,
  HEAT_SHIELD_DURATION_MS,
  type UndergroundActionId,
} from './Underground'
import { themeForTier, themeForIpoCount, type ThemeId } from './Themes'
import { storyBeat } from './StoryBeats'
import { loadOwnerFlags, type OwnerFlags } from '../owner/FeatureFlags'
import { createPendingBoost, bindBoostLabel, type PendingBoostItem } from './BoostInventory'
import {
  clampReputation,
  REPUTATION_START,
  reputationCostMult,
  reputationFromIllegalBusiness,
  reputationFromLegalBusiness,
  reputationFromLobby,
  reputationFromRaid,
  reputationFromScandal,
  reputationLoanBlocked,
  reputationPoliticsBlocked,
} from './Reputation'
import { currentWorldStage, type WorldStageId } from './WorldStage'
import {
  createRivalsState,
  tickRivals,
  RIVAL_EVENT_MIN_INCOME_PER_DAY,
  RIVAL_EVENT_MIN_FIRMS,
  RIVAL_EVENT_COOLDOWN_DAYS,
  RIVAL_EVENT_MIN_CASH,
  RIVAL_EVENT_MAX_DAMAGE_CASH_FRACTION,
  rivalById,
  lobbyAgainstRival,
  cooperateWithRival,
  mergeRival,
  mergeRivalCost,
  acceptRivalAlliance,
  rivalDef,
  isRivalUnlocked,
  type RivalFamilyState,
} from './Rivals'
import {
  checkNewVictories,
  type VictoryId,
  type VictoryContext,
  victoryDef,
} from './VictoryConditions'
import {
  appendChronicle,
  createChronicleEntry,
  createMonument,
  type ChronicleEntry,
  type LegacyMonument,
} from './Chronicle'
import { gameSeasonKey } from './GameClock'
import {
  pushGazette,
  headlinePurchase,
  headlineLoanDenied,
  headlineCrisis,
  headlineMonthlyIncome,
  headlineMarketRandom,
  headlinePoliticsRandom,
  type GazetteEntry,
  type GazetteCategory,
} from './BaronGazette'
import {
  type ActiveCrisis,
  type CrisisId,
  crisisDef,
  crisisTitle,
  pickRandomCrisis,
} from './CrisisEvents'
import { computePlayerTitle, type PlayerTitleDef } from './PlayerTitle'
import {
  activeCalendarEvents,
  calendarHeadline,
  calendarPassiveMult,
} from './CalendarEvents'
import {
  mechanicForVictory,
  hasMechanic,
  type VictoryMechanic,
} from './VictoryUnlocks'
import {
  createInsuranceState,
  insuranceDailyCost,
  raidFineMult,
  type InsuranceState,
} from './Insurance'
import {
  createCommodityMarket,
  COMMODITIES,
  tickCommodityPrices,
  type CommodityId,
  type CommodityMarketState,
} from './Commodities'
import {
  createInvestmentOffer,
  bindOfferText,
  type InvestmentOffer,
  type PendingInvestment,
} from './InvestmentOffers'
import {
  franchiseIncomeBonus,
  type FranchiseBranch,
  type FranchiseCity,
} from './Franchise'
import {
  namedManagerDef,
  managerDisplayName,
  NAMED_MANAGERS,
  namedManagerFirmBonus,
  managerApplicability,
  managerRequiredFirmLevel,
  type ManagerApplicability,
  type HiredNamedManager,
  type NamedManagerId,
} from './NamedManagers'
import {
  undergroundActionDef,
  type UndergroundMarketAction,
} from './UndergroundMarket'
import { rollAdvisorTip, ADVISOR_FEE, type AdvisorTip } from './AdvisorNPC'
import type { RivalAllianceOffer, RivalEvent } from './Rivals'
import { generateRivalEvent } from './Rivals'
import {
  type ActiveDisease,
  type DiseaseId,
  diseasesDailyDamage,
  eligibleDiseases,
  dailyDiagnosisChance,
  pickRandomDisease,
  diseaseDef,
  diseaseName,
} from './Diseases'
import {
  type Sibling,
  generateSiblings,
  tickSiblingYear,
  visitSibling as doVisitSibling,
  siblingInheritance,
  VISIT_SIBLING_COST,
} from './Siblings'
import {
  type FameState,
  type FameCareerType,
  createFameState,
  fameDailyIncome,
  applyFameAction,
  tickFameDecay,
} from './Fame'
import type { CharacterProfile } from './CharacterProfile'
import {
  createLifestyleState,
  lifestyleMonthlyExpense,
  lifestyleRentalIncome,
  lifestyleVehicleIncomeMult,
  stressIncomePenalty,
  BURNOUT_DAYS_CAP,
  WELLBEING_INCOME_FLOOR,
  dailyStressDelta,
  residenceSellValue,
  vehicleSellValue,
  defaultRentalIncome,
  defaultVehicleRentalIncome,
  homeRoomResearchBonus,
  homeRoomDailyStressReduction,
  hasHomeRoom,
  HOME_ROOMS,
  RESIDENCES,
  VEHICLES,
  PETS,
  WELLBEING_ACTIVITIES,
  setWellbeingIncomeProvider,
  randomPetName,
  petLifespanDays,
  expirePets,
  type OwnedPetEntry,
  type LifestyleState,
  type ResidenceId,
  type VehicleId,
  type PetId,
  type WellbeingActivityId,
  type HomeRoomId,
} from './Lifestyle'
import {
  LIFE_EVENTS,
  shouldTriggerLifeEvent,
  type LifeEventContext,
  lifeEventEligible,
  defaultLifeEventChoice,
  LIFE_EVENT_EXPIRE_DAYS,
  lifeEventTitle,
  lifeChoiceLabel,
  resolveConsequence,
  type ActiveLifeEvent,
  type PendingConsequence,
  type LifeEventId,
  type LifeEventDef,
  type EventChoiceRecord,
  type ChoiceRiskOutcome,
} from './LifeEvents'
import {
  createHealthState,
  dailyHealthDelta,
  healthIncomePenalty,
  HEALTH_STRESS_FLOOR,
  type HealthState,
} from './Health'
import {
  personalityIncomeMult,
  personalityCostMult,
  personalityReputationMult,
  personalityIllegalMult,
  type PersonalityId,
} from './PlayerPersonality'
import {
  createPlayerSkillsState,
  newlyUnlockedSkills,
  skillName,
  skillDesc,
  skillCostMult,
  skillPrestigeMult,
  skillPassiveMult,
  skillEventStressMult,
  type PlayerSkillsState,
  type PlayerSkillDef,
} from './PlayerSkills'
import { buildBaronRecord, dynastyHistorySummary, type BaronRecord, type BaronLifeSnapshot } from './BaronLegacy'
import {
  createFriendshipsState,
  tickFriendships,
  addFriend,
  spendTimeWithFriend,
  sendMoneyToFriend,
  availableToUnlockFriends,
  friendshipIncomeMult,
  friendshipCostMult,
  friendshipPrestigeMult,
  friendshipStressDaily,
  friendshipReputationMonthly,
  randomFriendName,
  FRIEND_SEND_MONEY_COST,
  type FriendshipsState,
  type FriendTypeId,
} from './Friendships'
import {
  createMentorEnemyState,
  assignRandomMentor,
  assignRandomEnemy,
  checkMentorQuests,
  completeMentorQuest,
  enemyIncomePenalty,
  enemyDef,
  enemyName,
  enemyTitle,
  mentorQuestLabel,
  mentorIncomeMult,
  mentorCostMult,
  mentorPrestigeMult,
  type MentorEnemyState,
} from './MentorEnemy'
import {
  toggleLegacyItem,
  legacyWealthBonus,
  legacyReputationBonus,
  legacyHasFamilyBusiness,
  calculateLegacyScore,
  publicMemoryTitle,
  type DynastyLegacyItemId,
} from './Dynasty'
import {
  EDUCATIONS,
  educationIncomeMult,
  educationResearchBonus,
  type EducationId,
} from './Education'
import {
  createHobbyState,
  hobbyProducerBonus,
  hobbyResearchBonus,
  hobbyMonthlyCost,
  tickHobbyMonth,
  type HobbyId,
  type HobbyState,
} from './Hobby'
import {
  createTravelState,
  travelDestinationDef,
  travelResearchBonus,
  travelIncomeBonus,
  travelPrestigeBonus,
  type TravelState,
  type TravelDestinationId,
} from './Travel'
import {
  createCityState,
  cityLabel,
  cityProducerBonus,
  type CityState,
  type CityId,
  type CityBranch,
  type CityLogEntry,
  type CityLogKind,
} from './ExpansionMap'
import {
  BRANCH_MAX_LEVEL,
  BRANCH_MIN_UNITS,
  BRANCH_QUOTE_TOLERANCE,
  BRANCH_LEVEL_WEIGHT,
  COUNTER_BUMP,
  COOP_PRESENCE_DROP,
  CITY_LOG_MAX,
  LOBBY_PRESENCE_DROP,
  PRESENCE_MAX,
  PRESENCE_MIN,
  PRESENCE_RELAX_PER_DAY,
  TAKEOVER_COST_FACTOR,
  TIER_PCT,
  TIER_HYSTERESIS,
  branchEligible,
  branchExtra,
  branchOpenCost,
  branchSectorMatch,
  branchShareOf,
  branchUpgradeCost,
  buildCityPath,
  cityMeta,
  computeShare,
  effectiveTier,
  presenceMod,
  tierBonus,
  tierOfPct,
  ATTENTION_BRANCH_MAX_PAYBACK_DAYS,
  ATTENTION_BRANCH_MIN_INCOME_GAIN,
  type BranchPreview,
  type CityMeta,
  type CityReq,
  type CityRuntime,
  type CityStep,
  type CityUnlockStatus,
  type ShareInfo,
  type ShareOptions,
} from './Cities'
import type { CountryId } from './Countries'
import {
  createTorpilState,
  torpilDef,
  torpilBusinessDiscount,
  torpilBypassCreditScore,
  torpilRaidWarning,
  torpilMediaProtect,
  type TorpilContactState,
  type TorpilId,
} from './TorpilNetwork'
import { pickDisaster, disasterDamage, disasterRawLoss, DISASTER_MAX_CASH_SHARE } from './NaturalDisasters'
import { progressPathSnapshot, type ProgressPathSnapshot } from './ProgressPath'
import {
  createEventPacingState,
  MINOR_RIVAL_NOTICE_COOLDOWN_DAYS,
  sanitizeEventPacingState,
  type EventPacingState,
} from './EventPacing'

export interface PendingUndo {
  id: string
  kind: 'manager_hire' | 'named_manager' | 'sell_producer'
  label: string
  cost: number
  expiresAt: number
  producerId?: string
  namedManagerId?: NamedManagerId
  soldCount?: number
  soldCost?: number
  /** Firma tamamen satıldıysa: satış anındaki görev ilişkileri (geri alınca aynen döner). */
  soldAssignedManager?: NamedManagerId
  soldGenericManager?: boolean
  soldAutoBuy?: boolean
}

/**
 * ENG3-01: günlük kapılar. Her alt sistem (tickDynasty, tickMarketNews, tickMentorEnemy…) bir oyun
 * gününde yalnız bir kez çalışır; son çalıştığı gün bu alanda tutulur. Kaydedilmezlerse yüklemeden
 * sonraki ilk tick aynı günün işlemini ikinci kez yapıyordu (çift stres/sağlık/eş/haber etkisi).
 */
export const DAY_GATE_KEYS = [
  'lastRivalEventDay', 'lastRivalTickDay', 'lastDiseaseTickDay', 'lastInsuranceChargeDay',
  'lastDynastyGameDay', 'lastMarketNewsGameDay', 'lastLifestyleTickDay', 'lastHealthTickDay',
  'lastPetTickDay', 'lastFameTickDay', 'lastSpouseTickDay', 'lastAgeMilestoneTickDay',
  'lastHobbyTickDay', 'lastMentorTickDay', 'lastLifeEventTickDay', 'lastAnnualSummaryDay',
  'lastSiblingTickYear',
] as const
export type DayGateKey = typeof DAY_GATE_KEYS[number]

/** ENG3-06: yükleme sırasında verilen güncelleme iadesi kalemi (currency: 'money' nakit, 'prestige' PP). */
export interface MigrationRefundItem {
  reasonKey: string
  amount: number
  currency: 'money' | 'prestige'
}

/** Tamamlanmış bir halka arz turunun kaydı (tarihçe listesi). */
export interface IpoRecord {
  round: number
  points: number
  /** Tur anındaki toplam kazanç değeri (merdiven ölçüsü). */
  value: number
  /** Oyun günü. */
  day: number
}

/**
 * Halka arz durumu (UI ve koç tek kaynak). Hiçbir şey sıfırlanmadığı için "tavsiye" yok: tur hazırsa
 * yapmak her zaman kazandırır. `value`/`threshold`: toplam kazanç ölçüsü (asla düşmez).
 */
export interface IpoAdvice {
  ready: boolean
  /** Sıradaki tur numarası (tamamlanan + 1). */
  round: number
  value: number
  threshold: number
  /** 0–100. */
  pct: number
  remaining: number
  /** Hazırsa tam ödül puanı (beceri/dostluk/miras çarpanları dahil), değilse bu turun temel puanı. */
  pointsToEarn: number
  multiplierNow: number
  multiplierAfter: number
  gainPct: number
  unlocks: IpoUnlock[]
}

/** Geçmiş tur listesinde saklanan en çok kayıt. */
const IPO_HISTORY_MAX = 60

/** ENG3-01: gelir çarpanını etkileyen süreli bonus (activeTimedMultipliers). */
export interface TimedMultiplier {
  id: 'ad_boost' | 'shop_boost' | 'golden_event' | 'crisis_income' | 'crisis_hold' | 'market_news' | 'weekly_event' | 'weekly_synergy' | 'calendar_event'
  factor: number
  remainingMs: number
  kind: 'real_time' | 'game_time' | 'calendar'
  refId: string | null
}

function msUntilLocalMidnight(now: Date): number {
  const next = new Date(now)
  next.setHours(24, 0, 0, 0)
  return next.getTime() - now.getTime()
}

/** Haftalık etkinlik takvim haftasına (Pazartesi başlangıçlı) bağlı: bir sonraki Pazartesi 00:00'a kadar. */
function msUntilNextLocalMonday(now: Date): number {
  const days = ((1 - now.getDay() + 7) % 7) || 7
  const next = new Date(now)
  next.setDate(next.getDate() + days)
  next.setHours(0, 0, 0, 0)
  return next.getTime() - now.getTime()
}

export interface SerializableState {
  money: number
  totalEarned: number
  totalClicks: number
  producers: Record<string, number>
  purchasedUpgrades: string[]
  prestigePoints: number
  lifetimePrestige: number
  lastSaveTime: number
  offlineSettledUntil?: number
  /** Görülen en büyük cihaz saati (ENG-04): saat geri alınınca tarih anahtarları geriye gitmesin. */
  wallClockHighWater?: number
  dailyLastClaim: string | null
  dailyStreak: number
  adIncomeBoostUntil: number
  rewardedAdsToday: number
  rewardedAdsDay: string
  luckyChestReady: boolean
  firmMaxedSeen?: Record<string, boolean>
  /** EMP-11 eski kayıt geçişi yapıldı mı (yeni kayıtlarda her zaman true yazılır). */
  upgradeTargetMigrated?: boolean
  /** v4: talep edilmemiş altın olay (id + kalan süre); yeniden yüklemede kaybolmaz */
  goldenEvent?: { id: string; remainingMs: number } | null
  research: Record<string, number>
  achievements: string[]
  missions: MissionProgress[]
  missionsDay: string
  comboBest: number
  eventsSeen: number
  sessionEarned: number
  businessesBoughtSession: number
  upgradesBoughtSession: number
  eventBoostUntil: number
  playTimeMs: number
  firstBusinessPlayTimeMs?: number | null
  gameTimeMs: number
  gamePaused?: boolean
  tutorialDone: boolean
  onboardingComplete?: boolean
  country?: CountryId
  ipoCount: number
  lifetimeTotalEarned: number
  managers: Record<string, boolean>
  stock: StockState
  bank: BankState
  weekly: WeeklyEventState
  milestonesReached: number[]
  managerDiscountActive: boolean
  dailyGoalEarned: number
  dailyGoalDay: string
  dailyGoalClaimed: boolean
  dailyGoalTargetSnapshot: number
  dailyGoalRewardSnapshot: number
  season: SeasonState
  prestigeTree: Record<string, boolean>
  managerAutoBuy: Record<string, boolean>
  autoBuyReservePct?: number
  nightEarningsSession: number
  hapticsEnabled: boolean
  reducedMotion: boolean
  difficulty?: 'easy' | 'normal' | 'hard'
  difficultyChosen?: boolean
  playerName: string
  birthYear: number
  playerGender: PlayerGender
  forcedUnlocks: string[]
  illegalHeat: number
  unlockedThemes: string[]
  activeTheme: ThemeId
  codexUnlockDates: Record<string, string>
  undergroundCooldowns: Record<string, number>
  heatShieldUntil: number
  heatProtectionUntil: number
  launderingUntil: number
  lastActiveAt: number
  pendingOfflineEarnings?: number
  offlineRewardBasis?: { gameDays: number; perGameDay: number; awayMs?: number } | null
  offlineRewardSettlementAt?: number | null
  offlineRewardPresentedSettlementAt?: number | null
  comebackClaimedDay: string | null
  comebackPending: number
  comebackSettlementAt?: number | null
  comebackPresentedSettlementAt?: number | null
  notificationPrefs: { dailyReward: boolean; passiveIncome: boolean; goalNear: boolean; webPush: boolean }
  surpriseInvestorUntil: number
  surpriseInvestorDay: string
  seenStoryBeats: string[]
  earnedBadges: string[]
  raidsToday: number
  raidsDay: string
  heatWasCritical: boolean
  heatSurvived: boolean
  undergroundLawyerUsed: boolean
  comebackClaimed: boolean
  streakMilestonesClaimed: number[]
  dynasty: DynastyState
  activeMarketNews: ActiveMarketNews | null
  shopBoostUntil: number
  upgradeDiscountActive: boolean
  undergroundTree: Record<string, number>
  advisorBuys: number
  empire: EmpireState
  gameStartYear: number
  pendingBoosts: PendingBoostItem[]
  chestPityCounter: number
  chestTickets: number
  campaign: CampaignState
  bankruptcyRecoveryPool?: number
  bankruptcyRecoveryClaimed?: boolean
  bankruptcySeizedSnapshot?: SeizedBusiness[]
  bankruptcyReport?: BankruptcyReport | null
  lastBankruptcyAt?: number
  bankruptcyCashGraceSince?: number
  reputation?: number
  rivals?: RivalFamilyState[]
  chronicle?: ChronicleEntry[]
  legacyMonuments?: LegacyMonument[]
  victoriesUnlocked?: VictoryId[]
  totalRaidsCaught?: number
  presidentSeasons?: number
  presidentSinceSeasonKey?: string | null
  lastWorldStageId?: WorldStageId
  childCrises?: { childId: string; type: 'gambler' | 'illegal' | 'scandal' }[]
  gazetteEntries?: GazetteEntry[]
  activeCrisis?: ActiveCrisis | null
  crisisIncomeMult?: number
  crisisIncomeUntil?: number
  crisisHoldBonusUntil?: number
  victoryMechanics?: VictoryMechanic[]
  bankruptcyCount?: number
  insurance?: InsuranceState
  commodities?: CommodityMarketState
  investmentOffer?: InvestmentOffer | null
  pendingInvestments?: PendingInvestment[]
  franchises?: FranchiseBranch[]
  namedManagers?: HiredNamedManager[]
  firmManagerAssignments?: Record<string, NamedManagerId>
  pendingRivalOffer?: RivalAllianceOffer | null
  undergroundMarketActive?: UndergroundMarketAction[]
  advisorTip?: AdvisorTip | null
  advisorTipDay?: number
  calendarPurchaseDay?: string
  lastCrisisGameDay?: number
  lastInvestmentOfferDay?: number
  playerTitleId?: string
  baronHistory?: BaronRecord[]
  baronCounter?: number
  currentBaronStartedGameDay?: number
  baronLifePeakNetWorth?: number
  baronLifeEarnedStart?: number
  baronLifeRaidsUninsured?: number
  baronLifeChildCrises?: number
  cities?: CityState
  torpil?: TorpilContactState[]
  producerModernized?: Record<string, boolean>
  pendingUndo?: PendingUndo | null
  eventPacing?: EventPacingState
  lastDisasterGameDay?: number
  lifestyle?: LifestyleState
  lifeEvents?: ActiveLifeEvent[]
  pendingConsequences?: PendingConsequence[]
  removeAdsOwned?: boolean
  vipPassActive?: boolean
  dynastyPassiveIncome?: number
  peakIncomePerDay?: number
  /** IPO2: halka arz ölçüsü = totalEarned + ipoOffset (eski kayıt eşlemesi; yeni kayıtta 0). */
  ipoOffset?: number
  /** IPO2: tamamlanan turların kaydı. */
  ipoHistory?: IpoRecord[]
  /** IPO2: eski kayıt geçişi yapıldı (bir kez). */
  ipo2Migrated?: boolean
  /** Eski sürümde (tur başına ×1,15) tamamlanmış turlar: bu turlar eski çarpanı korur (güncelleme gelir düşürmez). */
  legacyIpoRounds?: number
  /** ENG3-06: onaylanmamış güncelleme iadesi (yalnız ackMigrationRefund ile temizlenir). */
  migrationRefund?: { items: MigrationRefundItem[]; total: number } | null
  prestigeShopPurchased?: string[]
  eventChoiceHistory?: EventChoiceRecord[]
  characterAlignment?: { temiz: number; acımasız: number; gölge: number }
  abilityCooldowns?: Record<string, number>
  activeRivalEvents?: RivalEvent[]
  lastRivalEventFiredDay?: number
  health?: HealthState
  lastAnnualSummaryYear?: number
  /** ENG3-01: günlük kapılar (her alt sistem oyun günü başına bir kez çalışır). */
  dayGates?: Partial<Record<DayGateKey, number>>
  personality?: PersonalityId | null
  playerSkills?: PlayerSkillsState
  dailyRoutineDay?: number
  dailyRoutineUsed?: string[]
  friendships?: FriendshipsState
  mentorEnemy?: MentorEnemyState
  legacyScore?: number
  education?: EducationId | null
  hobby?: HobbyState
  ageMilestonesShown?: number[]
  travel?: TravelState
  diseases?: ActiveDisease[]
  siblings?: Sibling[]
  fameState?: FameState
  karma?: number
  characterProfile?: CharacterProfile | null
  characterIncomeDailyBonus?: number
  profileResearchBonus?: number
  profileExpenseMult?: number
  career?: CareerState
  producerLevels?: Record<string, number>
  tierEfficiency?: Record<number, number>
  producerUpgrades?: Record<string, string[]>
  /** ENG2-04: varlık alımlarında GERÇEKTE ödenen tutarlar (servet değerlemesi). Eski kayıtlarda yok → türetilir. */
  assetPaid?: Record<string, number>
  departments?: Record<string, number>
  dailyPlan?: DailyPlanState | null
  characterBackground?: CharacterBackgroundId | null
  departmentTasksClaimed?: DepartmentId[]
  netWorthHistory?: number[]
  pendingDecisions?: Array<
    | { type: 'marriage_crisis'; spouseId: string }
    | { type: 'annual_summary'; year: number; playerAge: number; totalEarned: number; businessCount: number; incomePerDay: number }
    | { type: 'age_milestone'; age: number; question: string }
  >
  /** TUR14 — son ~50 para hareketi (migration-safe; eski save'de yoksa boş). */
  moneyTransactions?: MoneyTransaction[]
}

export interface ProducerBreakdown {
  name: string
  owned: number
  basePerUnit: number
  lines: { label: string; value: string }[]
  totalPerDay: number
}

export type GameEvent =
  | { type: 'migration_refund'; items: MigrationRefundItem[]; total: number }
  | { type: 'money_changed' }
  | { type: 'passive_income' }
  | { type: 'stock_tick' }
  | { type: 'firm_maxed'; producerId: string; bonus: number }
  /** @deprecated v4: dokunma kaldırıldı; artık yayınlanmaz. */
  | { type: 'click'; amount: number; critical: boolean; x: number; y: number; combo: number }
  | { type: 'purchase' }
  | { type: 'prestige'; points: number; round: number; startingCash?: number }
  | { type: 'offline_earnings'; amount: number }
  | { type: 'daily_reward'; amount: number; streak: number }
  | { type: 'ad_boost'; until: number }
  | { type: 'chest_opened'; amount?: number; loot?: ChestLootResult }
  | { type: 'combo_changed'; combo: number; multiplier: number }
  | { type: 'golden_event'; event: GameEventDef; expiresAt: number }
  | { type: 'golden_event_preview'; hint: string; arrivesInMs: number }
  | { type: 'event_claimed'; event: GameEventDef; reward: number }
  | { type: 'event_missed'; event: GameEventDef }
  | { type: 'achievement'; def: AchievementDef; payout: number }
  | { type: 'mission_complete'; mission: MissionProgress }
  | { type: 'insurance_lapsed'; kinds: string[]; cost: number }
  | { type: 'lucky_chest_ready' }
  | { type: 'career_auto_work'; actions: string[]; money: number }
  | { type: 'underground_market_lapsed'; actions: string[]; cost: number }
  | { type: 'research_purchased'; nodeId: string; level: number }
  | { type: 'milestone_reached'; amount: number }
  | { type: 'monthly_bill_skipped'; kind: 'lifestyle' | 'hobby'; due: number; paid: number }
  | { type: 'life_event_expired'; eventId: string; title: string; choiceId: string; choiceLabel: string }
  | { type: 'firms_unlocked'; reason: 'actions' | 'wage' | 'other'; text: string }
  | { type: 'rank_up'; index: number; id: string; name: string; emoji: string; label: string }
  | { type: 'manager_hired'; producerId: string }
  | { type: 'stock_trade'; action: 'buy' | 'sell'; amount: number }
  | { type: 'weekly_updated'; progress: number; target: number }
  | { type: 'daily_goal_updated'; earned: number; target: number }
  | { type: 'day_night'; isNight: boolean }
  | { type: 'game_time' }
  | { type: 'game_pause'; paused: boolean }
  | { type: 'season_updated'; xp: number; tier: number }
  | { type: 'season_claimed'; tier: number; reward: string; track?: SeasonTrack }
  | { type: 'campaign_step'; chapterId: number; stepId: string; reward: string }
  | { type: 'premium_season_unlocked' }
  | { type: 'prestige_tree'; nodeId: string }
  | { type: 'market_event'; crash: boolean }
  | { type: 'macro_event'; headline: string; crash?: boolean }
  | { type: 'finance_tick'; headline?: string; snapshot?: import('./FinanceBank').BankInterestSnapshot }
  | { type: 'bankruptcy'; loss: number; reason: string; recoveryPool: number; seizedBusinesses: string[] }
  | { type: 'auto_buy'; producerId: string }
  | { type: 'nav_changed'; view: string }
  | { type: 'illegal_raid'; fine: number; producerId: string }
  | { type: 'producer_unlocked'; producerId: string }
  | { type: 'illegal_heat'; heat: number }
  | { type: 'underground_action'; actionId: string }
  | { type: 'story_beat'; beatId: string; text: string }
  | { type: 'comeback_ready'; amount: number }
  | { type: 'surprise_investor'; until: number }
  | { type: 'pending_boost_added'; label: string }
  | { type: 'boost_activated'; label: string }
  | { type: 'near_miss'; kind: string; message: string }
  | { type: 'match_result'; clubId: string; clubName: string; won: boolean; score: string; fanGain: number; bonus: number }
  | { type: 'theme_unlocked'; themeId: ThemeId }
  | { type: 'badge_earned'; badgeId: string }
  | { type: 'market_news'; headline: string; active: boolean }
  | { type: 'dynasty_update'; kind: string; name?: string }
  | { type: 'player_death'; age: number; causeId: DeathCauseId; emoji: string; label: string; message: string; hasHeir: boolean }
  | { type: 'baron_eulogy'; record: BaronRecord; hasHeir: boolean }
  | { type: 'disaster_hit'; title: string; emoji: string; city: string; damage: number; loss: number; covered: number; insured: boolean }
  | { type: 'undo_available'; label: string; cost: number; undoId: string }
  | { type: 'reputation_changed'; reputation: number; delta: number }
  | { type: 'world_stage'; stageId: WorldStageId; name: string }
  | { type: 'rival_action'; rivalId: string; headline: string }
  | { type: 'rival_surpassed'; rivalName: string; rivalWorth: number }
  | { type: 'victory_unlocked'; victoryId: VictoryId; name: string; emoji: string }
  | { type: 'victory_achieved'; victoryId: string; playerName: string; totalEarned: number; ipoCount: number; generation: number; alignment: string }
  | { type: 'rival_event'; event: import('./Rivals').RivalEvent }
  | { type: 'child_crisis'; childName: string; crisisType: string; message: string }
  | { type: 'gazette_headline'; headline: string; category: GazetteCategory }
  | { type: 'crisis_started'; crisisId: CrisisId; title: string }
  | { type: 'crisis_resolved'; crisisId: CrisisId; choiceId: string; summary: string }
  | { type: 'loan_denied'; reason: string }
  | { type: 'victory_mechanic_unlocked'; victoryId: VictoryId; title: string; description: string; emoji: string }
  | { type: 'rival_alliance_offer'; offer: RivalAllianceOffer }
  | { type: 'investment_offer'; offer: InvestmentOffer }
  /** v4: kabul edilen yatırım sonuçlandı; ödeme (anapara dahil) nakde eklendi. */
  | { type: 'investment_payout'; amount: number; cost: number }
  | { type: 'player_title'; title: PlayerTitleDef }
  | { type: 'calendar_event'; headline: string; emoji: string }
  | { type: 'skyline_building_click'; producerId: string; income: number; name: string }
  | { type: 'life_event_triggered'; eventDef: LifeEventDef }
  | { type: 'life_event_consequence'; headline: string; moneyDelta: number }
  | { type: 'health_changed'; health: number }
  | { type: 'annual_summary'; year: number; playerAge: number; totalEarned: number; businessCount: number; incomePerDay: number }
  | { type: 'skill_unlocked'; skill: PlayerSkillDef }
  | { type: 'marriage_crisis' }
  | { type: 'mentor_quest_completed'; questLabel: string; rewardLabel: string }
  | { type: 'enemy_appeared'; enemyName: string; title: string }
  | { type: 'friend_unlocked'; friendName: string; typeLabel: string }
  | { type: 'legacy_selected'; items: DynastyLegacyItemId[] }
  | { type: 'baron_legacy_card'; peakNetWorth: number; generation: number; ipoCount: number; reputation: number; legacyScore: number; publicTitle: string; publicEmoji: string }
  | { type: 'age_milestone'; age: number; question: string }
  | { type: 'social_status_changed'; score: number; title: string }
  | { type: 'disease_diagnosed'; diseaseId: DiseaseId; name: string; emoji: string }
  | { type: 'disease_treated'; diseaseId: DiseaseId; name: string }
  | { type: 'pet_died'; petId: PetId; petName: string; petEmoji: string }
  | { type: 'sibling_died'; siblingName: string; inheritance: number }
  | { type: 'fame_action'; careerName: string; fameDelta: number; newLevel: number }
  | { type: 'fame_changed'; fameLevel: number; label: string }
  | { type: 'life_event_risk_outcome'; headline: string; won: boolean }
  | { type: 'career_action'; actionId: CareerActionId; money: number; levelUp: boolean }
  | { type: 'career_wage'; amount: number }
  | { type: 'career_day_reset' }
  | { type: 'day_settled'; days: number; total: number; businessIncome: number; wage: number }
  | { type: 'career_phase_changed'; isEntrepreneur: boolean }
  | { type: 'daily_plan_updated' }

/** Yükseltme arama tablosu (perf: her gelir hesabında doğrusal UPGRADES.find yerine O(1)). */
const UPGRADE_BY_ID: ReadonlyMap<string, UpgradeDef> = new Map(UPGRADES.map((u) => [u.id, u]))
/** Firma arama tablosu (perf: birim/gelir hesabı her firma için doğrusal arama yapmasın). */
const PRODUCER_BY_ID: ReadonlyMap<string, ProducerDef> = new Map(PRODUCERS.map((p) => [p.id, p]))
const MILESTONE_THRESHOLDS = [1_000, 10_000, 100_000, 1_000_000, 10_000_000, 100_000_000]
const BASE_OFFLINE_CAP_GAME_DAYS = 365
/** Rastgele olay kaybının nakde oranı üst sınırı. */
const RANDOM_LOSS_CASH_FRACTION = 0.4
/** Offline ödül penceresi için asgari yokluk (ENG-04). */
/** Şans sandığı: oyun günü başına olasılık (canlı tetikleyici). */
export const LUCKY_CHEST_DAILY_CHANCE = 0.03
const OFFLINE_MIN_AWAY_MS = 10 * MS_PER_GAME_DAY
/** Geri dönüş bonusu: ≥ 24 sa yokluk, en çok 7 yokluk günü sayılır (ENG2-08). */
export const COMEBACK_MIN_AWAY_MS = 24 * 60 * 60_000
export const COMEBACK_MAX_DAYS = 7
const AD_BOOST_DURATION_MS = 5 * 60 * 1000
const STREAK_MILESTONES = [7, 14, 30]
const META_SYSTEMS_MIN_PLAY_MS = 180_000
const META_SYSTEMS_AFTER_FIRST_BUSINESS_MS = 120_000
const DAILY_REWARD_MIN_PLAY_MS = 90_000

/** Hanedan: en çok çocuk sayısı. */
export const MAX_CHILDREN = 3
const SPOUSE_GIFT_COST = 50_000
/** Skandalı reddet: itibar etkisi (seçenek metniyle aynı, ENG2-09). */
export const CRISIS_SCANDAL_DENY_REPUTATION = -15
/** Isı kalkanı: en düşük bedel ve etkinleştirmeden itibaren bekleme (ENG2-07). */
export const HEAT_SHIELD_MIN_COST = 2000
export const HEAT_SHIELD_COOLDOWN_MS = 30 * 60_000
export type DailyRoutineId = 'exercise' | 'read' | 'network' | 'family' | 'meditate'
/** Günlük rutin etkileri — TEK TABLO (önizleme ve uygulama aynı değerleri kullanır). */
export const DAILY_ROUTINE_EFFECTS: Record<DailyRoutineId, { stress: number; health: number; exerciseDays: number; nextDayIncomeBoost: number; networkIncomeShare: number; spouseSatisfaction: number; childHappiness: number }> = {
  exercise: { stress: 1, health: 5, exerciseDays: 2, nextDayIncomeBoost: 0, networkIncomeShare: 0, spouseSatisfaction: 0, childHappiness: 0 },
  read: { stress: 0, health: 0, exerciseDays: 0, nextDayIncomeBoost: 0.05, networkIncomeShare: 0, spouseSatisfaction: 0, childHappiness: 0 },
  network: { stress: 0, health: 0, exerciseDays: 0, nextDayIncomeBoost: 0, networkIncomeShare: 0.5, spouseSatisfaction: 0, childHappiness: 0 },
  family: { stress: 1, health: 0, exerciseDays: 0, nextDayIncomeBoost: 0, networkIncomeShare: 0, spouseSatisfaction: 5, childHappiness: 10 },
  meditate: { stress: 2, health: 0, exerciseDays: 0, nextDayIncomeBoost: 0, networkIncomeShare: 0, spouseSatisfaction: 0, childHappiness: 0 },
}
const SPOUSE_GIFT_SATISFACTION = 20
const SPOUSE_GIFT_STRESS_RELIEF = 5
const MARRIAGE_CRISIS_COST = 100_000

export type AttentionTab = 'home' | 'career' | 'firms' | 'market' | 'empire' | 'life'

/**
 * v4 dikkat öğesi: oyuncunun ŞU AN yapabileceği bir eylem. Kırmızı nokta sayısı ve sayfa şeridi
 * bu listeden beslenir. `kind` için çeviri anahtarı: `v4_att_<kind>`.
 */
export interface AttentionItem {
  id: string
  tab: AttentionTab
  sub?: string
  kind: string
  count?: number
}

/** Kariyerde alınabilir firma önerisi eşikleri (eski kırmızı nokta mantığı ile aynı). */
const ATTENTION_FIRM_MAX_PAYBACK_DAYS = 30
const ATTENTION_FIRM_MIN_INCOME_GAIN = 0.02

export class GameState {
  money = 0
  totalEarned = 0
  /** @deprecated v4: dokunma kaldırıldı; her zaman 0. */
  totalClicks = 0
  producers: Record<string, number> = {}
  purchasedUpgrades = new Set<string>()
  prestigePoints = 0
  lifetimePrestige = 0
  lastSaveTime = Date.now()
  /** ENG3-02: son kapatılan çevrimdışı penceresinin bitişi (epoch ms); aynı pencere iki kez sayılmaz. */
  offlineSettledUntil = 0
  dailyLastClaim: string | null = null
  dailyStreak = 0
  adIncomeBoostUntil = 0
  adBoostLabel = ''
  adBoostEmoji = '📺'
  eventBoostLabel = ''
  eventBoostEmoji = '✨'
  shopBoostLabel = ''
  shopBoostEmoji = '🛒'
  rewardedAdsToday = 0
  rewardedAdsDay = todayKey()
  luckyChestReady = false
  research: Record<string, number> = {}
  achievements = new Set<string>()
  missions: MissionProgress[] = []
  missionsDay = ''
  /** @deprecated v4: combo kaldırıldı; her zaman 0. */
  /** @deprecated v4: combo kaldırıldı; her zaman 0. */
  comboBest = 0
  /** v4: maksimuma ulaşmış ve 'firm_maxed' olayı üretilmiş firmalar */
  firmMaxedSeen: Record<string, boolean> = {}
  eventsSeen = 0
  sessionEarned = 0
  businessesBoughtSession = 0
  upgradesBoughtSession = 0
  eventBoostUntil = 0
  playTimeMs = 0
  firstBusinessPlayTimeMs: number | null = null
  gameTimeMs = 0
  gamePaused = false
  tutorialDone = false
  onboardingComplete = false
  country: CountryId = 'tr'
  ipoCount = 0
  lifetimeTotalEarned = 0
  managers: Record<string, boolean> = {}
  stock = createStockState()
  bank = createBankState()
  weekly = createWeeklyState()
  milestonesReached: number[] = []
  managerDiscountActive = false
  dailyGoalEarned = 0
  dailyGoalDay = dailyGoalDayKey()
  dailyGoalClaimed = false
  dailyGoalTargetSnapshot = DAILY_GOAL_MIN
  dailyGoalRewardSnapshot = 200
  season = createSeasonState()
  prestigeTree: Record<string, boolean> = {}
  managerAutoBuy: Record<string, boolean> = {}
  nightEarningsSession = 0
  hapticsEnabled = true
  reducedMotion = false
  removeAdsOwned = false
  vipPassActive = false
  lifestyle = createLifestyleState()
  lifeEvents: ActiveLifeEvent[] = []
  pendingConsequences: PendingConsequence[] = []
  eventChoiceHistory: EventChoiceRecord[] = []
  pendingDecisions: Array<
    | { type: 'marriage_crisis'; spouseId: string }
    | { type: 'annual_summary'; year: number; playerAge: number; totalEarned: number; businessCount: number; incomePerDay: number }
    | { type: 'age_milestone'; age: number; question: string }
  > = []
  characterAlignment: { temiz: number; acımasız: number; gölge: number } = { temiz: 0, acımasız: 0, gölge: 0 }
  abilityCooldowns: Record<string, number> = {}
  activeRivalEvents: RivalEvent[] = []
  private lastRivalEventDay = -1
  private lastRivalEventFiredDay = -999
  health = createHealthState()
  friendships = createFriendshipsState()
  mentorEnemy = createMentorEnemyState()
  legacyScore = 0
  education: EducationId | null = null
  hobby = createHobbyState()
  ageMilestonesShown: number[] = []
  travel = createTravelState()
  lastAnnualSummaryYear = -1
  personality: PersonalityId | null = null
  playerSkills = createPlayerSkillsState()
  diseases: ActiveDisease[] = []
  siblings: Sibling[] = generateSiblings()
  fameState: FameState = createFameState()
  karma = 0
  characterProfile: CharacterProfile | null = null
  characterIncomeDailyBonus = 0
  /** Onboarding: eğitim/meslek araştırma bonusu (SHELL-05), pasif çarpanda toplanır. */
  profileResearchBonus = 0
  /** Onboarding: yaşam tarzı aylık gider çarpanı (SHELL-05). */
  profileExpenseMult = 1
  career: CareerState = createCareerState()
  producerLevels: Record<string, number> = {}
  /** Sektör verimliliği seviyesi, tier başına (0..TIER_EFFICIENCY_MAX_LEVEL). */
  tierEfficiency: Record<number, number> = {}
  producerUpgrades: Record<string, string[]> = {}
  private assetPaid: Record<string, number> = {}
  departments: Record<DepartmentId, number> = createDepartmentState()
  dailyPlan: DailyPlanState | null = null
  characterBackground: CharacterBackgroundId | null = null
  departmentTasksClaimed: DepartmentId[] = []
  netWorthHistory: number[] = []
  private lastNetWorthSample = 0
  private lastDiseaseTickDay = 0
  private lastSiblingTickYear = 0
  dailyRoutineDay = 0
  dailyRoutineUsed: string[] = []
  difficulty: 'easy' | 'normal' | 'hard' = 'normal'
  difficultyChosen = false
  isNight = isGameNight(0)
  playerName = 'Baron'
  birthYear = 0
  playerGender: PlayerGender = 'male'
  forcedUnlocks = new Set<string>()
  illegalHeat = 0
  unlockedThemes = new Set<string>(['default', 'light', 'dark'])
  activeTheme: ThemeId = 'light'
  codexUnlockDates: Record<string, string> = {}
  undergroundCooldowns: Record<string, number> = {}
  heatShieldUntil = 0
  heatProtectionUntil = 0
  launderingUntil = 0
  lastActiveAt = Date.now()
  comebackClaimedDay: string | null = null
  comebackPending = 0
  comebackSettlementAt: number | null = null
  comebackPresentedSettlementAt: number | null = null
  notificationPrefs = { dailyReward: true, passiveIncome: true, goalNear: true, webPush: false }
  chestPityCounter = 0
  chestTickets = 0
  campaign = createCampaignState()
  surpriseInvestorUntil = 0
  surpriseInvestorDay = ''
  seenStoryBeats = new Set<string>()
  earnedBadges = new Set<string>()
  raidsToday = 0
  raidsDay = todayKey()
  heatWasCritical = false
  heatSurvived = false
  undergroundLawyerUsed = false
  advisorBuys = 0
  comebackClaimed = false
  streakMilestonesClaimed: number[] = []
  dynasty = createDynastyState()
  activeMarketNews: ActiveMarketNews | null = null
  shopBoostUntil = 0
  upgradeDiscountActive = false
  undergroundTree = createUndergroundTreeState()
  empire = createEmpireState()
  gameStartYear = 2026
  reputation = REPUTATION_START
  rivals = createRivalsState()
  chronicle: ChronicleEntry[] = []
  legacyMonuments: LegacyMonument[] = []
  victoriesUnlocked: VictoryId[] = []
  totalRaidsCaught = 0
  presidentSeasons = 0
  presidentSinceSeasonKey: string | null = null
  lastWorldStageId: WorldStageId = 'local'
  childCrises: { childId: string; type: 'gambler' | 'illegal' | 'scandal' }[] = []
  gazetteEntries: GazetteEntry[] = []
  activeCrisis: ActiveCrisis | null = null
  crisisIncomeMult = 1
  crisisIncomeUntil = 0
  crisisHoldBonusUntil = 0
  victoryMechanics: VictoryMechanic[] = []
  bankruptcyCount = 0
  insurance = createInsuranceState()
  commodities = createCommodityMarket()
  investmentOffer: InvestmentOffer | null = null
  pendingInvestments: PendingInvestment[] = []
  franchises: FranchiseBranch[] = []
  namedManagers: HiredNamedManager[] = []
  /** TUR14 P5 — firma(producerId) → atanmış isimli menajer. Boş = atanmamış. */
  firmManagerAssignments: Record<string, NamedManagerId> = {}
  pendingRivalOffer: RivalAllianceOffer | null = null
  undergroundMarketActive: UndergroundMarketAction[] = []
  advisorTip: AdvisorTip | null = null
  advisorTipDay = 0
  calendarPurchaseDay = ''
  lastCrisisGameDay = 0
  lastInvestmentOfferDay = 0
  playerTitleId = 'tycoon'
  baronHistory: BaronRecord[] = []
  baronCounter = 1
  currentBaronStartedGameDay = 1
  baronLifePeakNetWorth = 0
  baronLifeEarnedStart = 0
  baronLifeRaidsUninsured = 0
  baronLifeChildCrises = 0
  baronLifeFactoryRaidDamage = 0
  cities = createCityState()
  torpil = createTorpilState()
  producerModernized: Record<string, boolean> = {}
  pendingUndo: PendingUndo | null = null
  eventPacing = createEventPacingState()
  lastDisasterGameDay = 0
  dynastyPassiveIncome = 0
  peakIncomePerDay = 0
  /** IPO2: halka arz ölçüsüne eklenen denge (eski kayıtları merdivene yerleştirir; yeni oyunda 0). */
  ipoOffset = 0
  legacyIpoRounds = 0
  /** IPO2: tamamlanan turlar (en yeni sonda). */
  ipoHistory: IpoRecord[] = []
  /** ENG3-06: onaylanmamış güncelleme iadesi (kayda yazılır). */
  migrationRefundPending: { items: MigrationRefundItem[]; total: number } | null = null
  /** ENG3-06: bu yüklemede verilen iade kalemleri (finalizeMigrationRefund ile birleşir). */
  private migrationItemsLoad: MigrationRefundItem[] = []
  /** ENG3-06: iade olayı ilk abonesine bu oturumda teslim edildi mi. */
  private migrationRefundDelivered = false
  prestigeShopPurchased: string[] = []
  private lastCalendarEmitDay = ''
  private lastCommodityTick = Date.now()
  private lastInsuranceChargeDay = 0
  pendingBoosts: PendingBoostItem[] = []
  private lastRivalTickDay = 0
  private rivalWasAhead = new Set<string>()
  private lastIllegalRiskCheck = 0
  private lastHeatTick = 0
  private nudgeFlags = new Set<string>()
  /** Yokken biriken ? sadece reklamla toplan?r */
  pendingOfflineEarnings = 0
  /** REW-11: son çevrimdışı ödülün dayanağı (yokluk oyun günü, o andaki günlük üretim). Kayda yazılır. */
  offlineBasis: { gameDays: number; perGameDay: number; awayMs?: number } | null = null
  offlineRewardSettlementAt: number | null = null
  offlineRewardPresentedSettlementAt: number | null = null
  bankruptcyRecoveryPool = 0
  bankruptcyRecoveryClaimed = false
  bankruptcySeizedSnapshot: SeizedBusiness[] = []
  bankruptcyReport: BankruptcyReport | null = null
  lastBankruptcyAt = 0
  bankruptcyCashGraceSince = 0

  /** @deprecated v4: dokunma/combo kaldırıldı; ölü UI derlensin diye sabit 1. */
  comboMultiplier = 1
  private activeEvent: GameEventDef | null = null
  private activeEventExpires = 0
  private missedEvent: GameEventDef | null = null
  private eventTimer: number | null = null
  private eventExpireTimer: number | null = null
  private nextEventAt = 0
  private eventExpireAt = 0
  private eventScheduleRemainingMs = 0
  private eventExpireRemainingMs = 0
  private eventPreviewTimer: number | null = null
  private _checkingAchievements = false
  /** checkAchievements sırasında zirve izlemesi ertelenir (döngü sonunda tek seferde yapılır). */
  private peakTrackingDeferred = false
  /** incomePerDay kapsamında önbelleğe alınmış pasif çarpan (null = kapsam dışı). */
  private incomeScopePassive: number | null = null
  private _ensuringWeekly = false
  private lastNearMissToastAt = 0
  // DİKKAT: tick döngüsü requestAnimationFrame ile çalışıyor, yani tickStock'a
  // gelen `now` performance.now() ölçeğinde (sayfa açılışından beri ms).
  // Date.now() (epoch, ~1.7e12) ile başlatılırsa `now - lastStockTick` daima
  // eksi milyarlar çıkar ve koşul ASLA sağlanmaz → borsa fiyatları hiç
  // değişmezdi. Kardeş alanlar (lastDayNightCheck, lastAutoBuyTick, ...) zaten 0.
  private lastStockTick = 0
  private lastAutoBuyTick = 0
  private lastDayNightCheck = 0
  private lastMarketEventCheck = 0
  private passiveRecent: { at: number; amount: number }[] = []
  private lastGameClockEmit = 0
  private lastDynastyGameDay = 0
  private lastMarketNewsGameDay = 0

  private listeners = new Set<(event: GameEvent) => void>()
  private tickHandle: number | null = null
  private ownerFlags: OwnerFlags = {}

  constructor() {
    setWellbeingIncomeProvider(() => this.wellbeingEconomyIncome())
    for (const p of PRODUCERS) this.producers[p.id] = 0
    for (const r of RESEARCH_NODES) this.research[r.id] = 0
    for (const p of PRODUCERS) this.managers[p.id] = false
    for (const p of PRODUCERS) this.managerAutoBuy[p.id] = false
    this.ensureMissions()
    this.linkStress()
    this.applyOwnerFlags(loadOwnerFlags())
  }

  applyOwnerFlags(flags: OwnerFlags): void {
    this.ownerFlags = { ...flags }
    if (this.ownerFlags.free_boost) {
      this.adIncomeBoostUntil = Date.now() + 365 * 24 * 60 * 60_000
    }
  }

  private ownerFlag(id: string): boolean {
    return this.ownerFlags[id] === true
  }

  ensureSeason(): void {
    const key = seasonWeekKey()
    if (isLegacyGameSeasonKey(this.season.weekKey)) {
      this.season.weekKey = key
      return
    }
    if (this.season.weekKey !== key) {
      this.season = createSeasonState()
    }
  }

  ensureWeekly(): void {
    // Re-entrancy guard: createWeeklyState(this.incomePerDay()) below calls
    // incomePerDay() → weeklySynergyMult() → ensureWeekly() again. With a stale
    // weekKey and an owned producer, that re-entry recursed forever (stack
    // overflow). The guard makes any re-entrant call a no-op (it reads the
    // current weekly def for the in-flight income calc) so regeneration runs
    // exactly once. Income formula and weekly multiplier are unchanged.
    if (this._ensuringWeekly) return
    this._ensuringWeekly = true
    try {
      const key = calendarWeekKey()
      if (this.weekly.weekKey !== key || isLegacyGameWeekKey(this.weekly.weekKey)) {
        this.weekly = createWeeklyState(this.incomePerDay())
        return
      }
      if (this.weekly.rewardCash === undefined || this.weekly.rewardCash <= 0) {
        this.weekly.rewardCash = weeklyRewardCash(this.incomePerDay())
      }
    } finally {
      this._ensuringWeekly = false
    }
  }

  subscribe(listener: (event: GameEvent) => void): () => void {
    this.listeners.add(listener)
    // ENG3-06: güncelleme iadesi yüklemede verildiyse ilk abone bir kez alır (UI geç bağlansa da kaybolmaz;
    // pendingMigrationRefund() her zaman okunabilir).
    if (this.migrationRefundPending && !this.migrationRefundDelivered) {
      this.migrationRefundDelivered = true
      const p = this.migrationRefundPending
      queueMicrotask(() => {
        if (this.listeners.has(listener)) listener({ type: 'migration_refund', items: p.items, total: p.total } as GameEvent)
      })
    }
    return () => this.listeners.delete(listener)
  }

  /** ENG3-06 (salt okunur): onaylanmamış güncelleme iadesi (kalemler ve nakit toplamı), yoksa null. */
  pendingMigrationRefund(): { items: MigrationRefundItem[]; total: number } | null {
    return this.migrationRefundPending
  }

  /** ENG3-06: iade kartı kapatıldı; tekrar gösterilmez (kayda yazılır). */
  ackMigrationRefund(): void {
    this.migrationRefundPending = null
  }

  /** ENG3-06: yükleme sırasındaki iadeyi defter kaydıyla verir (nakit: creditMoney; PP: prestige). */
  private addMigrationRefund(reasonKey: string, amount: number, currency: 'money' | 'prestige', kind: string): void {
    if (!(amount > 0)) return
    // Kaynak 'reward' (UI'nın MoneySource etiket tablosu değişmesin diye); ayırt edici tür metadata.kind'da.
    if (currency === 'money') this.creditMoney(amount, { source: 'reward', countsAsEarned: false, metadata: { kind: 'migration_refund', reason: kind } })
    else this.prestigePoints += amount
    this.migrationItemsLoad.push({ reasonKey, amount, currency })
  }

  /** ENG3-06: yüklemedeki iadeleri bekleyen kayda birleştirir (bir kez; ack edilene dek kalır). */
  private finalizeMigrationRefund(): void {
    if (this.migrationItemsLoad.length === 0) return
    const items = [...(this.migrationRefundPending?.items ?? []), ...this.migrationItemsLoad]
    this.migrationRefundPending = { items, total: items.reduce((s, i) => s + (i.currency === 'money' ? i.amount : 0), 0) }
    this.migrationItemsLoad = []
  }

  private emit(event: GameEvent): void {
    for (const listener of this.listeners) listener(event)
  }

  private introFlowReady(): boolean {
    return this.onboardingComplete || this.tutorialDone
  }

  isIntroFlowReady(): boolean {
    return this.introFlowReady()
  }

  private hasAnyBusiness(): boolean {
    return Object.values(this.producers).some((count) => count > 0)
  }

  private ensureFirstBusinessTimestamp(): void {
    if (!this.hasAnyBusiness()) {
      this.firstBusinessPlayTimeMs = null
      return
    }
    if (this.firstBusinessPlayTimeMs == null) {
      this.firstBusinessPlayTimeMs = Math.max(0, this.playTimeMs - META_SYSTEMS_AFTER_FIRST_BUSINESS_MS)
    }
  }

  isMetaSystemsReady(): boolean {
    if (!this.introFlowReady()) return false
    if (!this.hasAnyBusiness()) return false
    this.ensureFirstBusinessTimestamp()
    const firstBusinessAt = this.firstBusinessPlayTimeMs ?? this.playTimeMs
    const firstBusinessReady = this.playTimeMs - firstBusinessAt >= META_SYSTEMS_AFTER_FIRST_BUSINESS_MS
    const playTimeReady = this.playTimeMs >= META_SYSTEMS_MIN_PLAY_MS
    return firstBusinessReady || playTimeReady
  }

  isEarlyGameProtected(): boolean {
    return !this.isMetaSystemsReady()
  }

  canShowDailyRewardPrompt(): boolean {
    return this.isMetaSystemsReady()
      && this.hasAnyBusiness()
      && this.playTimeMs >= DAILY_REWARD_MIN_PLAY_MS
  }

  startTick(): void {
    if (this.tickHandle !== null) return
    let last = performance.now()
    let lastPassiveGameDay = gameDay(this.gameTimeMs)
    const loop = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      const flowReady = this.introFlowReady()
      if (flowReady && !this.gamePaused) {
        this.playTimeMs += dt * 1000
      }
      const gameDt = flowReady && !this.gamePaused && dt > 0 && dt < 2 ? dt : 0
      if (gameDt > 0) {
        const gameMsDelta = realSecondsToGameMs(gameDt)
        this.gameTimeMs += gameMsDelta
        this.tickChildEducation(gameMsDelta)
        const currentPassiveGameDay = gameDay(this.gameTimeMs)
        if (currentPassiveGameDay < lastPassiveGameDay) lastPassiveGameDay = currentPassiveGameDay
        const passiveDays = currentPassiveGameDay - lastPassiveGameDay
        if (passiveDays > 0) {
          lastPassiveGameDay = currentPassiveGameDay
          setClockFloor(Date.now()) // ENG-04: duvar saati yüksek-su işareti (oturum içi de ilerlesin)
          // ENG3-01: beceri açılışı gün sınırında denetlenir (1 sn'lik meta tick'te değil); böylece
          // aynı kayıt aynı oyun gününde her zaman aynı çarpanı verir.
          this.checkSkillUnlocks()
          // Kariyer gün sıfırlaması — aksiyonlar tıklamaya gerek olmadan otomatik yenilensin.
          if (ensureCareerDay(this.career, currentPassiveGameDay)) {
            this.emit({ type: 'career_day_reset' })
            this.runAutoWork()
          }
          const currentIpd = PRODUCERS.reduce((sum, p) => sum + this.producerIncome(p), 0)
          if (currentIpd > this.peakIncomePerDay) this.peakIncomePerDay = currentIpd
          // Tek kaynak: günlük settlement kırılımı (UI ile birebir aynı).
          const settlement = this.dailySettlementBreakdown()
          // İş geliri her geçen gün için ödenir (çok günlü yakalama doğru).
          const income = settlement.businessIncome * passiveDays
          if (income > 0) this.creditMoney(income, { source: 'daily_business_income', countsAsEarned: true, metadata: { days: passiveDays } })
          // ENG2-08: şans sandığının CANLI tetikleyicisi (eskiden yalnız ölü click() yolu kuruyordu):
          // meta sistemler açıkken her oyun günü %3 şans, bekleyen sandık varken yeni sandık yok.
          if (!this.luckyChestReady && this.isMetaSystemsReady() && Math.random() < LUCKY_CHEST_DAILY_CHANCE) {
            this.luckyChestReady = true
            this.emit({ type: 'lucky_chest_ready' })
          }
          // Maaş günde yalnız bir kez (applyDailyWage lastWageDay ile korur);
          // çok günlü yakalamada bile maaş tekrar tekrar ödenmez.
          const wage = applyDailyWage(this.career, currentPassiveGameDay)
          this.setStress(this.career.stress)
          // Doğal toparlanma: işi olmayan/girişimci oyuncu dahil her gün (çok günlü
          // yakalamada gün başına, en çok 60 gün).
          for (let d = 0; d < Math.min(passiveDays, 60); d++) {
            applyDailyStressRecovery(this.career)
            this.setStress(this.career.stress)
          }
          if (wage > 0) {
            this.creditMoney(wage, { source: 'career_salary', countsAsEarned: true })
            this.emit({ type: 'career_wage', amount: wage })
            this.checkFirmsUnlock()
          }
          // TUR14 P5: yalnız ATANMIŞ (firması ayakta) isimli menajerlerin günlük
          // maaşı manager_salary debit'i olarak settlement'tan kesilir (boştaki
          // menajer maaş almaz). Çok günlü yakalamada her gün için ödenir.
          const managerSalary = settlement.managerSalary * passiveDays
          if (managerSalary > 0) {
            this.debitMoney(managerSalary, { source: 'manager_salary', metadata: { days: passiveDays } })
          }
          // ENG2-07: açık yeraltı pazarı eylemlerinin günlük bedeli; ödenemeyen eylem kapanır (heat'i zaten eklenmiştir).
          let marketPaid = 0
          const lapsedMarket: string[] = []
          for (const act of [...this.undergroundMarketActive]) {
            const dayCost = undergroundActionDef(act).dailyCost * passiveDays
            if (this.money >= dayCost) {
              this.debitMoney(dayCost, { source: 'expense', metadata: { kind: 'underground_market', action: act, days: passiveDays } })
              marketPaid += dayCost
            } else {
              this.undergroundMarketActive.splice(this.undergroundMarketActive.indexOf(act), 1)
              lapsedMarket.push(act)
            }
          }
          if (lapsedMarket.length > 0) this.emit({ type: 'underground_market_lapsed', actions: lapsedMarket, cost: marketPaid })
          const settledTotal = income + wage - managerSalary - marketPaid
          if (settledTotal !== 0) {
            this.emit({ type: 'day_settled', days: passiveDays, total: settledTotal, businessIncome: income, wage })
          }
        }
      }
      if (flowReady && !this.gamePaused) {
        this.tickStock(now)
        this.tickDayNight(now)
        this.tickAutoBuy(now)
        this.tickIllegalRisk(now)
        this.tickIllegalHeat(now)
        this.tickNearMiss(now)
      }
      if (flowReady && !this.gamePaused && now - this.lastGameClockEmit > 1000) {
        this.lastGameClockEmit = now
        const metaReady = this.isMetaSystemsReady()
        if (metaReady) {
          if (this.eventTimer === null && this.eventPreviewTimer === null && !this.activeEvent) {
            this.scheduleNextEvent()
          }
          this.tickMarketNews()
          this.tickDynasty()
          this.tickMetaSystems()
        } else {
          this.tickCommodities()
          this.tickUndoExpiry()
        }
        this.emit({ type: 'game_time' })
      }
      this.tickHandle = requestAnimationFrame(loop)
    }
    this.tickHandle = requestAnimationFrame(loop)
    this.scheduleNextEvent()
  }

  stopTick(): void {
    if (this.tickHandle !== null) {
      cancelAnimationFrame(this.tickHandle)
      this.tickHandle = null
    }
    this.freezeEventTimers()
  }

  isTicking(): boolean {
    return this.tickHandle !== null
  }

  isPaused(): boolean {
    return this.gamePaused
  }

  togglePause(): boolean {
    this.gamePaused = !this.gamePaused
    if (this.gamePaused) {
      this.freezeEventTimers()
    } else {
      this.resumeEventTimers()
    }
    this.emit({ type: 'game_pause', paused: this.gamePaused })
    if (!this.gamePaused) this.emit({ type: 'game_time' })
    return this.gamePaused
  }

  private freezeEventTimers(): void {
    const now = Date.now()
    if (this.eventPreviewTimer !== null) {
      clearTimeout(this.eventPreviewTimer)
      this.eventPreviewTimer = null
    }
    if (this.eventTimer !== null) {
      clearTimeout(this.eventTimer)
      this.eventTimer = null
      this.eventScheduleRemainingMs = Math.max(0, this.nextEventAt - now)
    }
    if (this.eventExpireTimer !== null) {
      clearTimeout(this.eventExpireTimer)
      this.eventExpireTimer = null
      this.eventExpireRemainingMs = Math.max(0, this.eventExpireAt - now)
    }
  }

  /** v4: aktif altın olayın kalan süresi (donmuş ya da çalışan zamanlayıcıya göre). */
  private goldenEventRemainingMs(): number {
    if (this.eventExpireRemainingMs > 0) return this.eventExpireRemainingMs
    const abs = this.eventExpireAt || this.activeEventExpires
    return abs > 0 ? Math.max(0, abs - Date.now()) : 0
  }

  private resumeEventTimers(): void {
    if (!this.isMetaSystemsReady()) {
      this.eventScheduleRemainingMs = computeGoldenEventDelay(this.eventsSeen, this.playTimeMs)
      this.nextEventAt = Date.now() + this.eventScheduleRemainingMs
      return
    }
    if (this.activeEvent && this.eventExpireRemainingMs > 0) {
      this.eventExpireAt = Date.now() + this.eventExpireRemainingMs
      this.activeEventExpires = this.eventExpireAt
      this.eventExpireTimer = window.setTimeout(() => {
        const event = this.activeEvent
        if (event) {
          this.missedEvent = event
          this.activeEvent = null
          this.emit({ type: 'event_missed', event })
        }
        this.scheduleNextEvent()
      }, this.eventExpireRemainingMs)
      this.eventExpireRemainingMs = 0
    } else if (!this.activeEvent) {
      const delay = this.eventScheduleRemainingMs > 0
        ? this.eventScheduleRemainingMs
        : computeGoldenEventDelay(this.eventsSeen, this.playTimeMs)
      this.eventScheduleRemainingMs = 0
      this.nextEventAt = Date.now() + delay
      this.eventTimer = window.setTimeout(() => this.spawnGoldenEvent(), delay)
    }
  }

  startEventLoop(): void {
    this.scheduleNextEvent()
  }

  private scheduleNextEvent(): void {
    if (this.eventTimer !== null) clearTimeout(this.eventTimer)
    if (this.eventPreviewTimer !== null) clearTimeout(this.eventPreviewTimer)
    this.eventTimer = null
    this.eventPreviewTimer = null
    if (!this.isMetaSystemsReady()) {
      this.eventScheduleRemainingMs = computeGoldenEventDelay(this.eventsSeen, this.playTimeMs)
      this.nextEventAt = Date.now() + this.eventScheduleRemainingMs
      return
    }
    if (this.gamePaused) {
      this.eventScheduleRemainingMs = computeGoldenEventDelay(this.eventsSeen, this.playTimeMs)
      this.nextEventAt = Date.now() + this.eventScheduleRemainingMs
      return
    }
    const delay = computeGoldenEventDelay(this.eventsSeen, this.playTimeMs)
    this.nextEventAt = Date.now() + delay
    this.eventScheduleRemainingMs = 0
    const previewDelay = Math.max(0, delay - EVENT_PREVIEW_LEAD_MS)
    if (previewDelay > 0) {
      this.eventPreviewTimer = window.setTimeout(() => {
        this.eventPreviewTimer = null
        if (!this.gamePaused && !this.activeEvent) {
          this.emit({
            type: 'golden_event_preview',
            hint: 'Yatırımcı, vergi iadesi veya viral reklam fırsatı geliyor…',
            arrivesInMs: EVENT_PREVIEW_LEAD_MS,
          })
        }
      }, previewDelay)
    }
    this.eventTimer = window.setTimeout(() => this.spawnGoldenEvent(), delay)
  }

  getNextGoldenEventInMs(): number {
    if (this.activeEvent) return 0
    return Math.max(0, this.nextEventAt - Date.now())
  }

  private spawnGoldenEvent(): void {
    if (!this.isMetaSystemsReady()) {
      this.scheduleNextEvent()
      return
    }
    if (this.gamePaused) {
      this.eventScheduleRemainingMs = computeGoldenEventDelay(this.eventsSeen, this.playTimeMs)
      return
    }
    if (this.activeEvent) {
      this.scheduleNextEvent()
      return
    }
    const event = pickRandomEvent()
    this.activeEvent = event
    this.activeEventExpires = Date.now() + event.durationMs
    this.eventExpireAt = this.activeEventExpires
    this.eventsSeen++
    this.emit({ type: 'golden_event', event, expiresAt: this.activeEventExpires })

    if (this.eventExpireTimer !== null) clearTimeout(this.eventExpireTimer)
    this.eventExpireRemainingMs = 0
    this.eventExpireTimer = window.setTimeout(() => {
      if (this.activeEvent?.id === event.id) {
        this.missedEvent = event
        this.activeEvent = null
        this.emit({ type: 'event_missed', event })
      }
      this.scheduleNextEvent()
    }, event.durationMs)
  }

  /** Aktif altın olayın bitiş zamanı (Date.now() ölçeği, ms); olay yoksa null. Salt-okunur. */
  goldenEventExpiresAt(): number | null {
    return this.activeEvent ? (this.eventExpireAt || this.activeEventExpires || null) : null
  }

  claimGoldenEvent(): boolean {
    if (!this.activeEvent) return false
    const event = this.activeEvent
    this.activeEvent = null
    if (this.eventExpireTimer !== null) clearTimeout(this.eventExpireTimer)

    this.grantPendingBoost(
      event.boostKind,
      event.boostDurationMs,
      event.pendingLabel,
      event.emoji,
      `event_${event.id}_pending`,
    )
    this.emit({ type: 'event_claimed', event, reward: 0 })
    this.emit({ type: 'pending_boost_added', label: event.pendingLabel })
    this.scheduleNextEvent()
    return true
  }

  acceptGoldenEventSmall(): boolean {
    if (!this.activeEvent) return false
    const event = this.activeEvent
    this.activeEvent = null
    if (this.eventExpireTimer !== null) clearTimeout(this.eventExpireTimer)
    const boostMs = (event as import('./Events').GameEventDef).acceptBoostDurationMs ?? Math.floor(event.boostDurationMs / 2)
    this.grantPendingBoost(
      event.boostKind,
      boostMs,
      event.pendingLabel,
      event.emoji,
      `event_${event.id}_pending`,
    )
    this.emit({ type: 'event_claimed', event, reward: 0 })
    this.emit({ type: 'pending_boost_added', label: event.pendingLabel })
    this.scheduleNextEvent()
    return true
  }

  dismissGoldenEvent(): void {
    this.activeEvent = null
    if (this.eventExpireTimer !== null) clearTimeout(this.eventExpireTimer)
    this.scheduleNextEvent()
  }

  restoreMissedEvent(): GameEventDef | null {
    const e = this.missedEvent
    this.missedEvent = null
    if (!e) return null
    this.activeEvent = e
    this.activeEventExpires = Date.now() + e.durationMs
    if (this.eventExpireTimer !== null) clearTimeout(this.eventExpireTimer)
    this.eventExpireTimer = window.setTimeout(() => {
      if (this.activeEvent?.id === e.id) {
        this.missedEvent = e
        this.activeEvent = null
        this.emit({ type: 'event_missed', event: e })
      }
      this.scheduleNextEvent()
    }, e.durationMs)
    this.emit({ type: 'golden_event', event: e, expiresAt: this.activeEventExpires })
    return e
  }

  hasMissedEvent(): boolean {
    return this.missedEvent !== null
  }

  getActiveGoldenEvent(): GameEventDef | null {
    return this.activeEvent
  }

  getEventBoostActive(): boolean {
    return Date.now() < this.eventBoostUntil
  }


  private lastBankruptcyCheck = 0

  private tickStock(now: number): void {
    if (now - this.lastStockTick >= STOCK_TICK_MS) {
      tickStockPrice(this.stock)
      this.lastStockTick = now
      this.emit({ type: 'stock_tick' })
    }
    const macro = tickMacro(this.stock, now)
    if (macro) {
      this.emit({ type: 'macro_event', headline: macro.headline, crash: macro.crash })
      if (macro.crash) this.emit({ type: 'market_event', crash: true })
    }
    if (now - this.lastMarketEventCheck > 300_000 && Math.random() < 0.05) {
      this.lastMarketEventCheck = now
      const crash = Math.random() < 0.5
      startMarketEvent(this.stock, crash)
      this.emit({ type: 'market_event', crash })
    }
    const interest = tickBankInterest(this.bank, this.stock.centralBankRate, now, this.money + portfolioValue(this.stock), researchDepositInterestMult(this.research))
    if (interest) {
      const snap = this.bank.lastInterestSnapshot
      if (snap && Math.abs(snap.net) >= 500_000) {
        this.emit({ type: 'finance_tick', headline: interest.headline, snapshot: snap })
      } else {
        this.emit({ type: 'finance_tick', snapshot: snap })
      }
      if (interest.bankrupt && !this.bankruptcyBlocked(now)) {
        this.resolveBankruptcy(fmt('bankruptcy_reason_interest', {}))
      }
    }
    if (
      this.bank.loan > 0
      && this.financeNetWorth() < this.bank.loan * BANKRUPTCY_LOAN_NETWORTH_RATIO
      && !this.bankruptcyBlocked(now)
      && now - this.lastBankruptcyCheck > 30_000
    ) {
      this.lastBankruptcyCheck = now
      this.resolveBankruptcy(fmt('bankruptcy_reason_networth_debt', {}))
    }
    this.checkBankruptcyTriggers(now)
  }

  /**
   * İflas bekleme süresi. `bankruptcyCooldownUntil` / `lastBankruptcyAt`
   * resolveBankruptcy'de Date.now() (epoch) ile yazılır; tick'in `now`'ı ise
   * performance.now() ölçeğindedir. İkisini doğrudan karşılaştırmak bir iflastan
   * sonra otomatik tetikleyicileri sonsuza dek kapatıyordu. Burada epoch ile epoch
   * karşılaştırılır; hiç iflas yaşanmadıysa oturum başı 2 dk koruması (perf `now`) sürer.
   */
  private bankruptcyBlocked(now: number): boolean {
    const wall = Date.now()
    if (wall <= this.bank.bankruptcyCooldownUntil) return true
    if (this.lastBankruptcyAt > 0) return wall - this.lastBankruptcyAt < BANKRUPTCY_COOLDOWN_MS
    return now < BANKRUPTCY_COOLDOWN_MS
  }

  private checkBankruptcyTriggers(now: number): void {
    if (this.bankruptcyBlocked(now)) return

    if (now - this.lastBankruptcyCheck > 30_000 && this.financeNetWorth() < BANKRUPTCY_FULL_NETWORTH_FLOOR) {
      this.lastBankruptcyCheck = now
      this.resolveBankruptcy(fmt('bankruptcy_reason_networth_negative', {}))
      return
    }

    if (this.money <= 0 && this.bank.loan > 0) {
      if (this.bankruptcyCashGraceSince === 0) this.bankruptcyCashGraceSince = now
      const graceElapsed = now - this.bankruptcyCashGraceSince
      const passive = this.incomePerDay()
      const canServiceDebt = passive >= this.bank.loan * BANKRUPTCY_DEBT_SERVICE_RATIO
      if (graceElapsed >= BANKRUPTCY_CASH_GRACE_MS && !canServiceDebt) {
        this.resolveBankruptcy(fmt('bankruptcy_reason_cash', {}))
      }
    } else {
      this.bankruptcyCashGraceSince = 0
    }
  }

  private maybeBankruptcyAfterFinancialShock(reason: string): void {
    const now = Date.now()
    if (now <= this.bank.bankruptcyCooldownUntil) return
    if (now - this.lastBankruptcyAt < BANKRUPTCY_COOLDOWN_MS) return
    if (this.financeNetWorth() <= BANKRUPTCY_FULL_NETWORTH_FLOOR) {
      this.resolveBankruptcy(reason)
    }
  }

  private tickDayNight(now: number): void {
    if (now - this.lastDayNightCheck < 1000) return
    this.lastDayNightCheck = now
    const weekend = isGameWeekend(this.gameTimeMs)
    if (weekend !== this.isNight) {
      this.isNight = weekend
      this.emit({ type: 'day_night', isNight: weekend })
    }
  }

  private tickIllegalHeat(now: number): void {
    if (this.ownerFlag('no_heat')) return
    if (now - this.lastHeatTick < 15_000) return
    this.lastHeatTick = now
    if (Date.now() < this.heatShieldUntil) return

    const prev = this.illegalHeat
    if (this.illegalHeat >= 80) this.heatWasCritical = true

    if (Date.now() < this.launderingUntil) {
      this.illegalHeat = Math.max(0, this.illegalHeat - 15)
    }

    const target = this.targetIllegalHeat()
    const decayMult = (1 + heatDecayBonus(this.prestigeTree)) * ugHeatDecayBonus(this.undergroundTree)
    if (Math.abs(target - this.illegalHeat) < 0.5) {
      this.illegalHeat = target
    } else if (target > this.illegalHeat) {
      const heatReduce = researchHeatGainReduction(this.research)
      this.illegalHeat += (target - this.illegalHeat) * 0.15 * (1 - heatReduce)
    } else {
      this.illegalHeat += (target - this.illegalHeat) * 0.15 * decayMult
    }
    if (target <= 0) this.illegalHeat = Math.max(0, this.illegalHeat - 2 * decayMult)

    if (this.heatWasCritical && this.illegalHeat < 55) {
      this.heatSurvived = true
      this.heatWasCritical = false
      this.checkAchievements()
    }

    if (this.illegalHeat >= 90 && !this.seenStoryBeats.has('heat_90')) {
      this.triggerStoryBeat('heat_90')
    } else if (this.illegalHeat >= 80 && !this.seenStoryBeats.has('heat_critical')) {
      this.triggerStoryBeat('heat_critical')
    } else if (this.illegalHeat >= 70 && !this.seenStoryBeats.has('heat_70')) {
      this.triggerStoryBeat('heat_70')
    } else if (this.illegalHeat >= 55 && !this.seenStoryBeats.has('heat_high')) {
      this.triggerStoryBeat('heat_high')
    } else if (this.illegalHeat >= 50 && !this.seenStoryBeats.has('heat_50')) {
      this.triggerStoryBeat('heat_50')
    } else if (this.illegalHeat >= 30 && !this.seenStoryBeats.has('heat_30')) {
      this.triggerStoryBeat('heat_30')
    }

    if (Math.round(prev) !== Math.round(this.illegalHeat)) {
      this.emit({ type: 'illegal_heat', heat: this.illegalHeat })
    }
    // reach_heat missions
    this.ensureMissions()
    for (const m of this.missions) {
      if (m.claimed || m.type !== 'reach_heat') continue
      if (this.illegalHeat >= m.target) {
        m.progress = m.target
        if (m.progress >= m.target && !m.notified) {
          m.notified = true
          this.emit({ type: 'mission_complete', mission: m })
        }
      }
    }
  }

  private targetIllegalHeat(): number {
    let owned = 0
    let types = 0
    for (const p of PRODUCERS) {
      if (!p.illegal) continue
      const n = this.producers[p.id] ?? 0
      if (n > 0) {
        types++
        owned += n
      }
    }
    if (types === 0) return 0
    let heat = Math.min(100, types * 12 + owned * 4)
    if (this.purchasedUpgrades.has('offshore_laundry')) heat *= 0.8
    if (this.hasCodexLegalComplete()) heat = Math.min(100, heat * 0.9)
    heat *= heatGainReduction(this.undergroundTree)
    heat *= 1 - empirePoliticsHeatReduction(this.empire.politics)
    heat += this.empire.darkIndustry.heatBonus
    heat += backgroundDef(this.characterBackground)?.heatBonus ?? 0 // SHELL-05: geçmiş kartındaki 'Heat +N'
    const heirRole = this.activeHeirRole()
    if (heirRole?.heatBonus) heat += heirRole.heatBonus
    return Math.max(0, heat)
  }

  illegalRiskLabel(): string {
    if (this.illegalHeat < 25) return 'Düşük'
    if (this.illegalHeat < 55) return 'Orta'
    if (this.illegalHeat < 80) return 'Yüksek'
    return 'Kritik'
  }

  illegalIncomePerDay(): number {
    return PRODUCERS.filter((p) => p.illegal).reduce((s, p) => s + this.producerIncome(p), 0)
  }

  legalIncomePerDay(): number {
    return this.incomePerDay() - this.illegalIncomePerDay()
  }

  /** @deprecated use incomePerDay — oyun günü bazlı pasif gelir */
  incomePerSecond(): number {
    return this.incomePerDay()
  }

  /** @deprecated use illegalIncomePerDay */
  illegalIncomePerSecond(): number {
    return this.illegalIncomePerDay()
  }

  /** @deprecated use legalIncomePerDay */
  legalIncomePerSecond(): number {
    return this.legalIncomePerDay()
  }

  private tickIllegalRisk(now: number): void {
    if (this.ownerFlag('no_heat')) return
    if (now - this.lastIllegalRiskCheck < 60_000) return
    this.lastIllegalRiskCheck = now
    if (Date.now() < this.heatProtectionUntil) return

    const today = todayKey()
    if (this.raidsDay !== today) {
      this.raidsDay = today
      this.raidsToday = 0
    }

    const heatMult = 1 + this.illegalHeat / 100
    for (const p of PRODUCERS) {
      if (!p.illegal || !p.riskChance) continue
      const owned = this.producers[p.id] ?? 0
      if (owned <= 0) continue
      // 'illegal_risk_down' (Avukat Ağı) baskın riskini −15% düşürür. Eskiden gelir çarpanı olarak yanlış bağlıydı (gelir −15%).
      const lawyerMult = this.purchasedUpgrades.has('illegal_risk_down') ? (UPGRADE_BY_ID.get('illegal_risk_down')?.value ?? 1) : 1
      const chance = Math.min(0.35, p.riskChance * heatMult * lawyerMult * (1 - raidChanceReduction(this.undergroundTree)))
      if (torpilRaidWarning(this.torpil) && Math.random() < 0.35) {
        this.addGazette(requiredDomainText('gz_raid_blocked_torpil'), 'player')
        break
      }
      if (Math.random() > chance) continue
      let finePct = (p.riskFinePct ?? 0.15) * (0.8 + this.illegalHeat / 200)
      finePct *= 1 - raidFineReduction(this.undergroundTree)
      const heirRaidReduction = this.activeHeirRole()?.raidPenaltyReduction ?? 0
      if (heirRaidReduction > 0) finePct *= 1 - heirRaidReduction
      const hukukReduction = hukukRaidReduction(this.departments['hukuk'] ?? 0)
      if (hukukReduction > 0) finePct *= 1 - hukukReduction
      if (hasRaidInsurance(this.prestigeTree) && this.raidsToday === 0) finePct *= 0.5
      if (this.insurance.illegal && this.raidsToday === 0) {
        this.raidsToday++
        this.addGazette(fmt('gz_raid_blocked_illegal', { name: this.playerName.trim() || 'Baron' }), 'player')
        break
      }
      finePct *= raidFineMult(this.insurance, this.raidsToday === 0)
      const fine = Math.floor(this.money * finePct)
      if (fine <= 0) continue
      this.debitMoney(fine, { source: 'expense', metadata: { kind: 'raid_fine' } })
      this.illegalHeat = Math.min(100, this.illegalHeat + 20)
      this.raidsToday++
      this.totalRaidsCaught++
      if (!this.insurance.business && !this.insurance.illegal) {
        this.baronLifeRaidsUninsured++
        if (p.tier >= 4) this.baronLifeFactoryRaidDamage = (this.baronLifeFactoryRaidDamage ?? 0) + 1
      }
      this.addReputation(reputationFromRaid())
      this.emit({ type: 'illegal_raid', fine, producerId: p.id })
      this.emit({ type: 'illegal_heat', heat: this.illegalHeat })
      this.emit({ type: 'money_changed' })
      this.maybeBankruptcyAfterFinancialShock(fmt('bankruptcy_reason_raid', {}))
      break
    }
  }

  private tickAutoBuy(now: number): void {
    const cooldown = autoBuyCooldownMs(this.prestigeTree)
    if (now - this.lastAutoBuyTick < cooldown) return
    this.lastAutoBuyTick = now
    for (const p of PRODUCERS) {
      if (!this.managerAutoBuy[p.id] || !this.canAutoBuyFirm(p.id) || this.isProducerMaxed(p.id)) continue
      if (!isProducerUnlocked(p, this.totalEarned, this.forcedUnlocks, this.ipoCount)) continue
      // H2-17: otomatik alım nakdi sıfırlamaz — rezerv (en az 1 günlük gider ve oyuncunun yüzdesi) kalmalı.
      const nextCost = this.producerCostFor(p, this.producers[p.id] ?? 0, 1)
      if (this.money - nextCost < this.autoBuyReserve()) continue
      if (this.buyProducer(p.id, 1)) {
        this.emit({ type: 'auto_buy', producerId: p.id })
        break
      }
    }
  }

  /** Oyuncunun belirlediği otomatik alım rezervi (nakdin %'si, 0–90). Varsayılan %10. */
  autoBuyReservePct = 10

  setAutoBuyReservePct(pct: number): void {
    this.autoBuyReservePct = Math.max(0, Math.min(90, Math.round(Number.isFinite(pct) ? pct : 10)))
  }

  /** Günlük zorunlu çıkışlar (sigorta + atanmış menajer maaşları + yeraltı pazarı + kredi faizi eşdeğeri). */
  dailyOutflow(): number {
    const bd = this.dailySettlementBreakdown()
    const loanInterest = bd.periodic.filter((x) => x.id === 'loan_interest').reduce((a, x) => a - x.perDay, 0)
    return bd.managerSalary + bd.insurance + this.undergroundMarketDailyCost() + Math.max(0, loanInterest)
  }

  /** Otomatik alımın dokunmayacağı nakit: max(1 günlük gider, nakdin %pct'i). UI "Rezerv: ₺…" gösterir. */
  autoBuyReserve(): number {
    return Math.max(this.dailyOutflow(), this.money * (this.autoBuyReservePct / 100))
  }


  /** Gece: +%10 (+Gece Kuşu). Gündüz: yalnız 'Sabah Enerjisi' düğümü (eski tıklama bonusu kaldırıldı). */
  dayNightPassiveBonus(): number {
    // ENG3-01: oyun saatinden hesaplanır (isNight alanı tick'te saniyede bir güncellenir; gün
    // sınırında gelir o gecikmeli değeri kullanıp yüklemeden sonra farklı sonuç veriyordu).
    if (!isGameNight(this.gameTimeMs)) return dayBonusExtra(this.prestigeTree)
    return 0.1 + nightBonusExtra(this.prestigeTree)
  }

  /** Haftalık tüm-işletme çarpanı (Yatırım Maratonu). */
  weeklyGlobalMult(): number {
    this.ensureWeekly()
    const def = getWeeklyDef(this.weekly)
    if (def.id === 'marathon_week' && def.bonus) return 1 + def.bonus * (this.weekly.adDoubled ? 2 : 1)
    return 1
  }

  weeklyProducerBonus(producerId: string): number {
    this.ensureWeekly()
    const def = getWeeklyDef(this.weekly)
    if (def.producerId === producerId && def.bonus) {
      return 1 + def.bonus * (this.weekly.adDoubled ? 2 : 1)
    }
    return 1
  }

  weeklySynergyMult(): number {
    this.ensureWeekly()
    const def = getWeeklyDef(this.weekly)
    if (def.id === 'synergy_week') return 2 * (this.weekly.adDoubled ? 2 : 1)
    return 1
  }


  researchCostWithWeekly(baseCost: number): number {
    this.ensureWeekly()
    const def = getWeeklyDef(this.weekly)
    if (def.id === 'research_sale') return Math.floor(baseCost * (1 - 0.3))
    return baseCost
  }


  /**
   * H1-17: çevrimdışı birikim sınırı oyuncunun AŞAMASINA göre büyür: yeni oyuncu 30 oyun günü (~6 dk gerçek)
   * ile başlar, toplam kazanç ₺10K → ₺1B arasında log ölçekte 365 güne (tam sınır) çıkar. 24 saat yokluk artık
   * yeni oyuncunun servetinin katlarını ödemez. Araştırma/prestij bonusları üstüne eklenir.
   */
  offlineBaseCapDays(): number {
    const earned = Math.max(this.totalEarned, this.lifetimeTotalEarned)
    const t = Math.max(0, Math.min(1, Math.log10(Math.max(1, earned) / 10_000) / 5))
    return Math.round(30 + (BASE_OFFLINE_CAP_GAME_DAYS - 30) * t)
  }

  offlineCapMs(): number {
    return this.offlineBaseCapDays() * MS_PER_GAME_DAY + researchOfflineBonusMs(this.research) + offlineBonusMs(this.prestigeTree)
  }

  /** REW-11 (salt okunur): bekleyen çevrimdışı ödülün dayanağı. Ödül yoksa ya da dayanak bilinmiyorsa null. */
  offlineRewardBasis(): { gameDays: number; perGameDay: number; awayMs?: number } | null {
    if (!this.hasPendingOfflineReward() || !this.offlineBasis) return null
    return { gameDays: this.offlineBasis.gameDays, perGameDay: this.offlineBasis.perGameDay, awayMs: this.offlineBasis.awayMs }
  }

  offlineCapGameDays(): number {
    return Math.floor(this.offlineCapMs() / MS_PER_GAME_DAY)
  }

  vipPassIncomeBonus(): number {
    return this.vipPassActive ? 1.25 : 1
  }

  /** IPO2: eski "pazar doygunluğu" cezası (T15+ firma, 3 IPO yoksa gelir ×0.5^eksik) kaldırıldı: gizliydi ve ilerlemeyi cezalandırıyordu. */
  private marketSaturationPenalty(): number {
    return 1
  }

  /**
   * Stres + tükenmişlik + kariyer stresi + sağlık gelir cezalarının BİRLEŞİK çarpanı (ENG-02).
   * Dört ayrı ceza birbiriyle çarpılıp ×0.04'e kadar iniyordu; artık toplam kayıp en çok
   * %40'tır (WELLBEING_INCOME_FLOOR) ve neden olduğu `wellbeingIncomeBreakdown()` ile okunur.
   */
  wellbeingIncomeFactor(): number {
    const b = this.wellbeingIncomeBreakdown()
    return b.combined
  }

  /**
   * Salt-okunur: gelirin neden düştüğünü gösterir. Her kalem 1 = ceza yok, 0.9 = %10 kayıp.
   * `combined` = alt sınırlanmış toplam çarpan; `raw` = sınırdan önceki ham çarpım; `floored` = sınır devrede mi.
   * `worst` = en büyük kayıp kalemi ('stress' | 'burnout' | 'career' | 'health' | null) — UI "neden" satırı için.
   */
  wellbeingIncomeBreakdown(): {
    stress: number
    burnout: number
    career: number
    health: number
    raw: number
    combined: number
    floored: boolean
    worst: 'stress' | 'burnout' | 'career' | 'health' | null
    stressLevel: number
    burnoutDays: number
    healthLevel: number
  } {
    const st = this.lifestyle.stress
    const bd = this.lifestyle.burnoutDays
    // stressIncomePenalty tükenmişlik (≥3 gün) ve yüksek stresi tek sayıda verir; ayrıştır.
    const burnout = bd >= 3 ? stressIncomePenalty(0, bd) : 1
    const stress = stressIncomePenalty(st, 0)
    const career = 1 - careerStressPenalty(this.career.stress)
    const health = healthIncomePenalty(this.health.health)
    const stressPart = stressIncomePenalty(st, bd) // tükenmişlik ve yüksek stres tek kalemde (min)
    const raw = stressPart * career * health
    const combined = Math.max(WELLBEING_INCOME_FLOOR, raw)
    const items = [['stress', stress], ['burnout', burnout], ['career', career], ['health', health]] as const
    let worst: 'stress' | 'burnout' | 'career' | 'health' | null = null
    let worstV = 0.999
    for (const [k, v] of items) {
      if (v < worstV) { worstV = v; worst = k }
    }
    return { stress, burnout, career, health, raw, combined, floored: raw < WELLBEING_INCOME_FLOOR, worst, stressLevel: st, burnoutDays: bd, healthLevel: this.health.health }
  }

  globalMultiplier(): number {
    // PRES-01: çarpan toplam KAZANILAN puana bağlı (lifetimePrestige). Harcama (dükkan, ağaç, araştırma)
    // kalıcı geliri düşürmez; harcanabilir bakiye yalnızca satın alma için kullanılır.
    let mult = this.prestigeIncomeMultiplier() * (1 + prestigeMultBonus(this.prestigeTree))
    mult *= this.ipoRoundsFactor(this.ipoCount)
    for (const id of this.purchasedUpgrades) {
      const u = UPGRADE_BY_ID.get(id)
      if (u?.effect === 'global_mult') mult *= u.value
    }
    if (this.baselineProjection === 0) {
      if (Date.now() < this.adIncomeBoostUntil) mult *= 2
      if (Date.now() < this.shopBoostUntil) mult *= 1.5
      if (this.getEventBoostActive()) mult *= 3
    }
    mult *= 1 + globalSynergyBonus(this.producers) * researchSynergyMultiplier(this.research) * this.weeklySynergyMult()
    mult *= 1 + passiveBonus(this.prestigeTree)
    if (this.hasCodexLegalComplete()) mult *= 1.05
    if (this.ownerFlag('income_x2')) mult *= 2
    mult *= this.marketNewsGlobalMult()
    mult *= this.weeklyGlobalMult()
    const trait = activeDynastyTrait(this.dynasty)
    // Eş memnuniyeti trait bonusunu güçlendirir (yüksek memnuniyette +%50)
    const traitBase = traitPassiveMult(trait)
    const satMult = spouseSatisfactionMult(this.dynasty)
    mult *= 1 + (traitBase - 1) * satMult
    mult *= 1 + heirCareerPassiveBonus(this.dynasty)
    if (hasNode(this.prestigeTree, 'dynasty_1')) {
      const t = activeDynastyTrait(this.dynasty)
      if (t === 'merchant' || t === 'diplomat') mult *= 1.05
    }
    mult *= 1 + this.legacyMonuments.length * 0.004
    mult *= this.crisisIncomeFactor()
    if (this.baselineProjection === 0 && Date.now() < this.crisisHoldBonusUntil) mult *= 1.4
    mult *= calendarPassiveMult()
    mult *= 1 + franchiseIncomeBonus(this.franchises)
    // TUR14 P5: isimli menajer gelir etkisi artık GLOBAL değil; yalnız atandığı
    // firmaya (producerIncome içinde, firmManagerAssignments üzerinden) uygulanır.
    for (const act of this.undergroundMarketActive) {
      const def = undergroundActionDef(act)
      if (def.incomeMult) mult *= 1 + def.incomeMult
    }
    mult *= this.vipPassIncomeBonus()
    mult *= this.wellbeingIncomeFactor()
    mult *= lifestyleVehicleIncomeMult(this.lifestyle)
    mult *= this.marketSaturationPenalty()
    if (this.annualFocusBonus === 'work' && gameDay(this.gameTimeMs) <= this.annualFocusBonusUntilDay) {
      mult *= 1.1
    }
    mult *= personalityIncomeMult(this.personality)
    mult *= skillPassiveMult(this.playerSkills)
    if (gameDay(this.gameTimeMs) <= this.dailyReadBonusUntilDay) mult *= 1.05
    mult *= friendshipIncomeMult(this.friendships)
    mult *= mentorIncomeMult(this.mentorEnemy)
    mult *= enemyIncomePenalty(this.mentorEnemy)
    mult *= educationIncomeMult(this.education)
    mult *= 1 + travelIncomeBonus(this.travel, gameDay(this.gameTimeMs))
    // Character path bonus
    const { temiz, acımasız, gölge } = this.characterAlignment
    const pathMax = Math.max(temiz, acımasız, gölge)
    if (pathMax >= 6) mult *= 1.05
    if (pathMax >= 12) mult *= 1.05
    mult *= 1 + dynastyGenerationBonus(this.dynasty.generation)
    mult *= 1 + pazarlamaGlobalBonus(this.departments['pazarlama'] ?? 0)
    const softCap = 8 + this.ipoCount * IPO_LADDER.softCapPerRound
    if (mult > softCap) mult = softCap + (mult - softCap) * 0.25
    return mult
  }

  /**
   * ENG3-01 (salt okunur): gelir çarpanını etkileyen SÜRELİ bonusların listesi ve kalan süresi.
   * kind: 'real_time' (duvar saati: reklam, mağaza, altın etkinlik, kriz), 'game_time' (piyasa haberi,
   * oyun gününe bağlı), 'calendar' (takvim: haftalık etkinlik, resmi/özel gün). refId: haber, haftalık
   * etkinlik veya takvim etkinliğinin kimliği. Metin UI'da i18n anahtarıyla yazılır.
   */
  activeTimedMultipliers(): TimedMultiplier[] {
    const out: TimedMultiplier[] = []
    const now = Date.now()
    const push = (m: TimedMultiplier) => { out.push(m) }
    if (now < this.adIncomeBoostUntil) push({ id: 'ad_boost', factor: 2, remainingMs: this.adIncomeBoostUntil - now, kind: 'real_time', refId: null })
    if (now < this.shopBoostUntil) push({ id: 'shop_boost', factor: 1.5, remainingMs: this.shopBoostUntil - now, kind: 'real_time', refId: null })
    if (this.getEventBoostActive()) push({ id: 'golden_event', factor: 3, remainingMs: this.eventBoostUntil - now, kind: 'real_time', refId: null })
    if (now < this.crisisIncomeUntil && this.crisisIncomeMult !== 1) push({ id: 'crisis_income', factor: this.crisisIncomeMult, remainingMs: this.crisisIncomeUntil - now, kind: 'real_time', refId: null })
    if (now < this.crisisHoldBonusUntil) push({ id: 'crisis_hold', factor: 1.4, remainingMs: this.crisisHoldBonusUntil - now, kind: 'real_time', refId: null })
    const news = this.activeMarketNewsDef()
    if (news && this.activeMarketNews && this.marketNewsGlobalMult() !== 1) {
      push({ id: 'market_news', factor: this.marketNewsGlobalMult(), remainingMs: Math.max(0, this.activeMarketNews.expiresGameTimeMs - this.gameTimeMs), kind: 'game_time', refId: news.id })
    }
    const nowDate = trustedNow()
    const toMidnight = msUntilLocalMidnight(nowDate)
    const toMonday = msUntilNextLocalMonday(nowDate)
    this.ensureWeekly()
    const wGlobal = this.weeklyGlobalMult()
    if (wGlobal !== 1) push({ id: 'weekly_event', factor: wGlobal, remainingMs: toMonday, kind: 'calendar', refId: this.weekly.eventId })
    const wSyn = this.weeklySynergyMult()
    if (wSyn !== 1) push({ id: 'weekly_synergy', factor: wSyn, remainingMs: toMonday, kind: 'calendar', refId: this.weekly.eventId })
    for (const ev of activeCalendarEvents()) {
      if (ev.passiveMult) push({ id: 'calendar_event', factor: ev.passiveMult, remainingMs: toMidnight, kind: 'calendar', refId: ev.id })
    }
    return out
  }

  passiveMultiplier(): number {
    const eduResearch = educationResearchBonus(this.education)
    const hobResearch = hobbyResearchBonus(this.hobby)
    const travelRes = travelResearchBonus(this.travel, gameDay(this.gameTimeMs))
    const homeRes = homeRoomResearchBonus(this.lifestyle)
    const bgResearch = (backgroundDef(this.characterBackground)?.researchBonus ?? 0) + this.profileResearchBonus
    const heirResearch = (this.activeHeirRole()?.researchBonus ?? 0) + this.heirCareerEffects().research
    const argeRes = argeBonus(this.departments['arge'] ?? 0)
    return this.globalMultiplier() * researchPassiveBonus(this.research) * (1 + this.dayNightPassiveBonus()) * (this.prestigeShopPurchased.includes('passive_bonus_15') ? PASSIVE_BONUS_SHOP_MULT : 1) * (1 + eduResearch + hobResearch + travelRes + homeRes + bgResearch + heirResearch + argeRes)
  }


  /**
   * TUR15-B — Gelir pipeline'ının faktör ayrıştırması. `producerIncome` bu
   * listeyi AYNI çarpım sırasıyla katlar; snapshot ise aile bazında (manager,
   * seviye, upgrade, eskime…) marjinal etkileri buradan türetir. Formül kopyası
   * yoktur: pipeline'a eklenen her yeni bonus buraya faktör olarak eklenmelidir.
   */
  producerIncomeFactors(def: ProducerDef): ProducerIncomeFactors {
    const owned = this.producers[def.id] ?? 0
    const factors: IncomeFactor[] = []
    if (owned === 0) return { base: 0, owned: 0, factors, passiveMult: 1 }
    for (const id of this.purchasedUpgrades) {
      const u = UPGRADE_BY_ID.get(id)
      if (u?.effect === 'producer_mult' && u.producerId === def.id) factors.push({ id: 'upgrades', mult: u.value })
    }
    factors.push({ id: 'synergy', mult: 1 + producerSynergyBonus(def.id, this.producers) * researchSynergyMultiplier(this.research) * this.weeklySynergyMult() })
    // TUR14 P5 — Menajer bonusu: firmaya isimli menajer ATANMIŞSA yalnız onun
    // firmaya özel bonusu uygulanır; generic legacy müdür bonusu UYGULANMAZ
    // (iki bonus üst üste binmez). Atama yoksa generic müdür geçerlidir.
    const assignedMgrId = this.firmManagerAssignments[def.id]
    if (assignedMgrId) {
      const amdef = namedManagerDef(assignedMgrId)
      if (amdef) factors.push({ id: 'manager', mult: 1 + namedManagerFirmBonus(amdef, def.id) })
    } else {
      factors.push({ id: 'manager', mult: managerMultiplier(this.managers, def.id) })
    }
    factors.push({ id: 'weekly', mult: this.weeklyProducerBonus(def.id) })
    factors.push({ id: 'firm_maxed', mult: 1 + this.firmMaxedBonus(def.id) })
    if (def.illegal) factors.push({ id: 'illegal_bonus', mult: traitIllegalMult(activeDynastyTrait(this.dynasty)) })
    if (def.illegal) factors.push({ id: 'illegal_bonus', mult: personalityIllegalMult(this.personality) })
    if (def.illegal) factors.push({ id: 'illegal_bonus', mult: 1 + this.heirIllegalBonus() })
    factors.push({ id: 'market_news', mult: this.marketNewsProducerMult(def.id) })
    factors.push({ id: 'spouse', mult: spouseProducerBonus(this.dynasty, def.id, hasNode(this.prestigeTree, 'dynasty_1')) })
    if (def.illegal) factors.push({ id: 'underground', mult: illegalIncomeBonus(this.undergroundTree) })
    if (def.illegal) factors.push({ id: 'illegal_bonus', mult: 1 + (backgroundDef(this.characterBackground)?.illegalBonus ?? 0) }) // SHELL-05
    if (def.category === 'dark') {
      factors.push({ id: 'empire_dark', mult: empireDarkProductionMult(this.empire.darkIndustry, this.gameTimeMs) })
    }
    if (def.category === 'sport') {
      const club = this.empire.football.find((c) => c.clubId === def.id)
      if (club) factors.push({ id: 'empire_sport', mult: empireFootballIncomeMult(club) })
      factors.push({ id: 'empire_sport', mult: researchFootballBonus(this.research) })
      if (this.heirCareerEffects().footballIncome > 0) factors.push({ id: 'empire_sport', mult: 1 + this.heirCareerEffects().footballIncome })
    }
    // (TUR14 P5: eski global isimli-menajer producerMult döngüsü kaldırıldı —
    //  etki artık yalnız atanmış firmaya, yukarıda uygulanıyor.)
    const hobbyBonus = hobbyProducerBonus(this.hobby, def.id)
    if (hobbyBonus > 0) factors.push({ id: 'hobby', mult: 1 + hobbyBonus })
    const cityBonus = this.cities ? (cityProducerBonus(this.cities, def.category) ?? 0) : 0
    if (cityBonus > 0) factors.push({ id: 'city', mult: 1 + cityBonus })
    const branchMult = this.branchMultFor(def.id)
    if (branchMult !== 1) factors.push({ id: 'branch', mult: branchMult })
    const firmLv = this.producerLevels[def.id] ?? 1
    if (firmLv > 1) factors.push({ id: 'firm_level', mult: firmLevelIncomeMult(firmLv) })
    const tierLv = this.tierEfficiency[def.tier] ?? 0
    if (tierLv > 0) factors.push({ id: 'tier_efficiency', mult: tierEfficiencyMultFor(tierLv) })
    const firmPurchased = this.producerUpgrades[def.id] ?? []
    if (firmPurchased.length > 0) factors.push({ id: 'firm_upgrades', mult: 1 + firmUpgradeIncomeBonus(def, firmPurchased) })
    if (!def.illegal) factors.push({ id: 'departments', mult: 1 + operasyonLegalBonus(this.departments['operasyon'] ?? 0) })
    if (def.category === 'finance') factors.push({ id: 'departments', mult: 1 + finansProducerBonus(this.departments['finans'] ?? 0) })
    return { base: scaledBaseIncome(def.baseIncome, def), owned, factors, passiveMult: this.incomeScopePassive ?? this.passiveMultiplier() }
  }

  producerIncome(def: ProducerDef): number {
    const f = this.producerIncomeFactors(def)
    if (f.owned === 0) return 0
    let mult = 1
    for (const factor of f.factors) mult *= factor.mult
    return f.base * f.owned * mult * f.passiveMult
  }

  /**
   * TEK GELİR KAYNAĞI: Bu üreticinin (mevcut adet + addedQty) adetteyken üreteceği
   * günlük geliri, `producerIncome` ile BİREBİR aynı pipeline'ı (sinerji, firma
   * seviyesi, upgrade, manager, modernize, şehir/hobi bonusları ve tüm global
   * çarpanlar) kullanarak hesaplar. UI kendi gelir formülünü yazmamalı; satın alma
   * ön izlemesi ve gerçekleşen gelir bu fonksiyondan türetilmelidir.
   *
   * Saftır: adet alanını geçici olarak değiştirir ve okuma bittikten sonra geri alır
   * (senkron; aradan başka iş geçmez).
   */
  /**
   * H1-06: süreli artışlar (reklam ×2, mağaza ×1.5, altın olay ×3, kriz bonusu) önizleme/geri dönüş hesabına
   * SIZMAZ — "Satın alınca +₺818/gün, ≈5 gün" artış bitince yanlış çıkıyordu. `baseline` içinde bu çarpanlar yok sayılır.
   */
  private baselineProjection = 0
  baseline<T>(fn: () => T): T {
    this.baselineProjection++
    try { return fn() } finally { this.baselineProjection-- }
  }

  /** Süreli artışlar (reklam/mağaza/altın olay) hariç günlük gelir: "önce/sonra" farkı koçun söylediği değerle aynı çıkar. */
  baselineIncomePerDay(): number {
    return this.baseline(() => this.incomePerDay())
  }

  projectedProducerIncome(def: ProducerDef, addedQty: number): number {
    return this.baseline(() => this.projectedProducerIncomeRaw(def, addedQty))
  }

  private projectedProducerIncomeRaw(def: ProducerDef, addedQty: number): number {
    const owned = this.producers[def.id] ?? 0
    const target = Math.max(0, owned + addedQty)
    if (target === 0) return 0
    const had = Object.prototype.hasOwnProperty.call(this.producers, def.id)
    const prev = this.producers[def.id]
    // Empire (spor/siyaset) gelir bonusları satın almada syncEmpireFromProducers ile
    // güncellenir; ön izleme gerçek satın alma ile eşit olsun diye empire de geçici
    // olarak projeksiyonla eşitlenir. Yalnız sync'in dokunduğu iki alan (politics.level
    // ve football dizisi) snapshot'lanır ve finally'de geri yüklenir → saf kalır.
    const prevPoliticsLevel = this.empire.politics.level
    const prevFootball = this.empire.football
    this.empire.football = prevFootball.map((c) => ({ ...c }))
    this.producers[def.id] = target
    try {
      syncEmpireFromProducers(this.empire, this.producers)
      return this.producerIncome(def)
    } finally {
      if (had) this.producers[def.id] = prev!
      else delete this.producers[def.id]
      this.empire.politics.level = prevPoliticsLevel
      this.empire.football = prevFootball
    }
  }

  /** `qty` adet satın almanın bu firmanın günlük gelirine ekleyeceği gerçek artış. */
  producerIncomeBuyDelta(def: ProducerDef, qty: number): number {
    return this.baseline(() => this.projectedProducerIncomeRaw(def, qty) - this.producerIncome(def))
  }

  /** Bu firmanın tek bir biriminin (tüm çarpanlar dahil) günlük geliri. */
  producerUnitIncome(def: ProducerDef): number {
    const owned = this.producers[def.id] ?? 0
    if (owned > 0) return this.baseline(() => this.producerIncome(def)) / owned
    return this.projectedProducerIncome(def, 1)
  }

  /**
   * Firma SATIN ALMA kilidi. Yeni oyuncu önce kariyere girmeli:
   * bir iş seçilmiş VE (≥3 kariyer aksiyonu VEYA kariyer geliri ≥ ₺1.000).
   * Zaten firma sahibi olan / girişimci olan oyuncular (ve eski save'ler) kilitsizdir.
   * Kilit YALNIZ satın almayı engeller; katalog her zaman görülebilir.
   */
  firmsPurchaseUnlocked(): boolean {
    if (this.career.isEntrepreneur) return true
    if (this.anyProducerOwned()) return true
    if (this.career.jobId == null) return false
    return (this.career.actionsTotal ?? 0) >= 3 || this.career.totalWageEarned >= 1000
  }

  private firmsUnlockSeen = false
  /**
   * H1-15: firma kilidi açıldığı AN tek olay (`firms_unlocked` + sebep) — pasif maaşla açılsa da duyurulur.
   * Kural tek yerde (`firmsPurchaseUnlocked`): ≥3 kariyer aksiyonu VEYA ≥₺1.000 kariyer geliri.
   */
  checkFirmsUnlock(): void {
    if (this.firmsUnlockSeen) return
    if (!this.firmsPurchaseUnlocked()) return
    this.firmsUnlockSeen = true
    const actions = this.career.actionsTotal ?? 0
    const reason: 'actions' | 'wage' | 'other' = actions >= 3 ? 'actions' : this.career.totalWageEarned >= 1000 ? 'wage' : 'other'
    const text = reason === 'actions' ? fmt('firms_unlocked_actions_fmt', { n: 3 }) : reason === 'wage' ? fmt('firms_unlocked_wage_fmt', { n: formatMoney(1000) }) : ''
    this.emit({ type: 'firms_unlocked', reason, text })
  }

  /** UI ilerleme ipucu için kilit durumu (eşik: 3 aksiyon / ₺1.000 kariyer geliri). */
  firmsPurchaseLockStatus(): { locked: boolean; jobSelected: boolean; actions: number; income: number; actionsNeeded: number; incomeNeeded: number } {
    return {
      locked: !this.firmsPurchaseUnlocked(),
      jobSelected: this.career.jobId != null || this.career.isEntrepreneur,
      actions: this.career.actionsTotal ?? 0,
      income: Math.round(this.career.totalWageEarned),
      actionsNeeded: 3,
      incomeNeeded: 1000,
    }
  }

  /** Aktif gelir çarpanları — UI'da dalgalanma açıklaması için */
  incomeModifierChips(): { emoji: string; label: string; detail: string }[] {
    const chips: { emoji: string; label: string; detail: string }[] = []
    if (isGameNight(this.gameTimeMs)) {
      chips.push({ emoji: '📅', label: 'Hafta sonu', detail: `Pasif +${Math.round(this.dayNightPassiveBonus() * 100)}%` })
    } else if (this.dayNightPassiveBonus() > 0) {
      chips.push({ emoji: '📅', label: 'Hafta içi', detail: `Pasif +${Math.round(this.dayNightPassiveBonus() * 100)}%` })
    }
    const news = this.activeMarketNewsDef()
    if (news) {
      chips.push({ emoji: '📰', label: 'Piyasa haberi', detail: news.headline })
    }
    if (Date.now() < this.adIncomeBoostUntil) chips.push({ emoji: '📺', label: 'Reklam boost', detail: 'Gelir x2' })
    if (Date.now() < this.shopBoostUntil) chips.push({ emoji: '🛒', label: 'Mağaza boost', detail: 'Gelir x1.5' })
    if (this.getEventBoostActive()) chips.push({ emoji: '✨', label: 'Altın etkinlik', detail: 'Gelir x3' })
    const weekly = getWeeklyDef(this.weekly)
    if (weekly.bonus) {
      chips.push({ emoji: '🗓️', label: weekly.name, detail: `+${Math.round(weekly.bonus * 100)}% bonus` })
    }
    if (this.lifetimePrestige > 0) {
      chips.push({ emoji: '📈', label: 'IPO çarpanı', detail: `x${this.prestigeIncomeMultiplier().toFixed(2)}` })
    }
    const torpilDisc = torpilBusinessDiscount(this.torpil)
    if (torpilDisc > 0) {
      chips.push({ emoji: '🤝', label: 'Torpil ağı', detail: `İşletme alımında %${Math.round(torpilDisc * 100)} indirim` })
    }
    if (this.franchises.length > 0) {
      const fb = franchiseIncomeBonus(this.franchises)
      chips.push({ emoji: '🏪', label: 'Franchise', detail: `${this.franchises.length} şube · +%${Math.round(fb * 100)} pasif` })
    }
    const branchCount = this.cities.branches?.length ?? 0
    if (branchCount > 0) {
      chips.push({ emoji: '🏙️', label: 'Şubeler', detail: `${branchCount} şube · ${this.cities.unlocked.length} şehir` })
    }
    for (const ev of activeCalendarEvents()) {
      chips.push({ emoji: ev.emoji, label: ev.name, detail: ev.headline })
    }
    const synActive = getActiveSynergies(this.producers).filter((s) => s.active).length
    if (synActive > 0) {
      chips.push({ emoji: '⚡', label: 'Sinerji', detail: `${synActive} aktif kombinasyon bonusu` })
    }
    return chips
  }

  activeMarketNewsDef(): MarketNewsDef | null {
    if (!this.activeMarketNews) return null
    if (this.gameTimeMs >= this.activeMarketNews.expiresGameTimeMs) {
      this.activeMarketNews = null
      return null
    }
    return newsDef(this.activeMarketNews.defId) ?? null
  }

  currentMarketHeadline(): string | null {
    return this.activeMarketNewsDef()?.headline ?? null
  }

  private marketNewsGlobalMult(): number {
    const n = this.activeMarketNewsDef()
    if (!n) return 1
    if (n.effect === 'global_up') return 1 + n.value
    if (n.effect === 'global_down') return 1 - n.value
    if (n.effect === 'synergy_up') return 1 + n.value * 0.5
    return 1
  }


  private marketNewsProducerMult(producerId: string): number {
    const n = this.activeMarketNewsDef()
    if (n?.effect === 'producer_up' && n.producerId === producerId) return 1 + n.value
    return 1
  }

  private tickMarketNews(): void {
    if (!this.isMetaSystemsReady()) return
    if (this.activeMarketNews && this.gameTimeMs >= this.activeMarketNews.expiresGameTimeMs) {
      this.activeMarketNews = null
      this.emit({ type: 'market_news', headline: '', active: false })
    }
    const day = gameDay(this.gameTimeMs)
    if (day === this.lastMarketNewsGameDay || this.activeMarketNews) return
    if (day % 4 !== 0) return
    this.lastMarketNewsGameDay = day
    const def = pickMarketNews(day)
    // ENG3-01: haber, gün başında başlayıp gün başında biter (tick aralığına bağlı değil).
    this.activeMarketNews = {
      defId: def.id,
      expiresGameTimeMs: (day - 1) * MS_PER_GAME_DAY + newsDurationMs(def),
    }
    this.emit({ type: 'market_news', headline: def.headline, active: true })
  }

  private tickDynasty(): void {
    const day = gameDay(this.gameTimeMs)
    if (day === this.lastDynastyGameDay) return
    this.lastDynastyGameDay = day
    const metaReady = this.isMetaSystemsReady()
    syncEmpireFromProducers(this.empire, this.producers)
    const { matchBonus, election, matches } = tickEmpireDaily(this.empire, this.producers, this.gameTimeMs, gameYear(this.gameTimeMs))
    if (matchBonus > 0) this.creditMoney(matchBonus, { source: 'football_bonus', countsAsEarned: true, metadata: { kind: 'football_match' } })
    for (const m of matches) {
      this.emit({ type: 'match_result', ...m })
    }
    if (election) this.triggerStoryBeat('election_year')
    this.tickPresidentSeasons()
    if (metaReady) {
      this.tickRivalFamilies(day)
      this.tickChildCrises()
      this.maybeSpawnChildCrisis()
    }
    if (gameYear(this.gameTimeMs) === 2027 && !this.seenStoryBeats.has('year_2027')) {
      this.triggerStoryBeat('year_2027')
    }
    if (metaReady) this.tickMortality()
    if (!this.dynasty.spouseName || this.dynastyKids().length >= MAX_CHILDREN) return
    const married = this.dynasty.marriedGameDay ?? day
    if (day - married < 5) return
    if (Math.random() > 0.4) return
    const child = {
      id: `c${day}_${this.dynasty.children.length}`,
      name: pickChildName([...this.dynasty.children, ...this.siblings]), // kardeş adıyla çakışmaz (devirden sonra "kardeş Deniz + çocuk Deniz")
      trait: randomChildTrait(),
      bornGameDay: lifeGameDay(this.gameTimeMs), // H3-02: hayat-günü (ekonomi günü değil)
      educationXp: 0,
      ...pickChildRiskProfile(),
    }
    this.dynasty.children.push(child)
    this.addGazette(fmt('gz_child_born', { name: this.playerName.trim() || 'Baron', child: child.name, risk: child.riskLabel }), 'player')
    this.emit({ type: 'dynasty_update', kind: 'child_born', name: child.name })
  }

  private tickChildEducation(gameMsDelta: number): void {
    if (this.dynasty.children.length === 0) return
    const days = gameMsDelta / MS_PER_GAME_DAY
    const academyMult = this.dynastyAcademyActive() ? 2 : 1
    const gain = educationXpPerGameDay() * days * academyMult
    if (gain <= 0) return
    for (const child of this.dynasty.children) {
      if (child.educationXp >= CHILD_EDUCATION_MAX) continue
      child.educationXp = Math.min(CHILD_EDUCATION_MAX, child.educationXp + gain)
    }
  }

  marrySpouse(spouseId: string): boolean {
    if (this.dynasty.spouseName) return false
    const s = spouseOption(spouseId)
    if (!s || !this.canAfford(s.cost)) return false
    const allowed = s.gender === (this.playerGender === 'male' ? 'female' : 'male')
    if (!allowed || (this.dynasty.exSpouseIds ?? []).includes(s.id)) return false
    this.debitMoney(s.cost, { source: 'expense', metadata: { kind: 'marriage' } })
    this.dynasty.spouseId = s.id
    this.dynasty.spouseName = s.name
    this.dynasty.spouseTrait = s.trait
    this.dynasty.marriedGameDay = gameDay(this.gameTimeMs)
    this.emit({ type: 'dynasty_update', kind: 'married', name: s.name })
    this.emit({ type: 'money_changed' })
    return true
  }

  /** Salt-okunur: devir için seçilebilecek çocuklar (şu an oyuncu olan çocuk hariç). */
  successionCandidates(): ChildRecord[] {
    return this.dynastyKids()
  }

  /**
   * H3-05: yöneticinin KENDİ çocukları (şu an yöneten mirasçı kaydı hariç). UI "Çocuklar n/3" ve çocuk
   * listesi için tek kaynak; yöneten kendi çocuğu gibi görünmez.
   */
  dynastyKids(): ChildRecord[] {
    return this.dynasty.children.filter((c) => c.id !== this.dynasty.activeHeirId)
  }

  /**
   * Salt-okunur: ölüm ekranı özeti (ENG-05/SHELL-01). `canSucceed` = seçilebilir çocuk var;
   * `heirlessPenalty` = mirasçısız devirde kesilecek nakit (sigorta dahil); `pending` = ölüm bekliyor mu.
   */
  deathSummary(): { pending: boolean; age: number; restartAge: number; canSucceed: boolean; candidates: { id: string; name: string; heirRole: string | undefined }[]; heirlessPenalty: number; insured: boolean; generation: number } {
    const d = this.dynasty.pendingDeath
    return {
      pending: d !== null,
      age: d ? d.age : this.playerAge(),
      // Devirden/mirasçısız devamdan sonra yöneticinin YAŞI (kart bunu vaat eder; aynı sayıyı motor uygular).
      restartAge: this.canSuccessionNow() ? SUCCESSION_START_AGE : this.heirlessRestartAge(),
      canSucceed: this.successionCandidates().length > 0,
      candidates: this.successionCandidates().map((c) => ({ id: c.id, name: c.name, heirRole: c.heirRole })),
      heirlessPenalty: this.heirlessDeathPenalty(),
      insured: this.insurance.dynasty,
      generation: this.dynasty.generation,
    }
  }

  successionToChild(childId: string): boolean {
    const child = this.dynasty.children.find((c) => c.id === childId)
    if (!child || child.id === this.dynasty.activeHeirId) return false
    const prevName = this.playerName
    this.playerName = child.name
    // H3-05: yeni yönetici eski eşin çocuğudur — eş (annesi) ayrılır ve yeniden evlenebilir; kardeşleri artık
    // "çocuk" değil kardeştir (aday havuzu boşalır, yeni nesil kendi çocuklarını doğurur).
    const femaleNames = new Set(['Elif', 'Mira', 'Lina', 'Sude', 'Nisa'])
    const siblingsNow = this.dynasty.children.filter((c) => c.id !== child.id)
    this.siblings = siblingsNow.map((c) => ({
      id: `sibling_${c.id}`,
      name: c.name,
      relation: femaleNames.has(c.name) ? 'sister' as const : 'brother' as const,
      age: Math.max(0, Math.floor(childAgeYears(this.gameTimeMs, c.bornGameDay))),
      relationshipScore: 70,
      isAlive: true,
    }))
    this.dynasty.children = [child]
    // Yeni yönetici eski eşin çocuğudur: o eş aday listesinde çıkmaz; yöneticinin cinsiyeti çocuğun adından alınır.
    if (this.dynasty.spouseId) this.dynasty.exSpouseIds = [...(this.dynasty.exSpouseIds ?? []), this.dynasty.spouseId]
    this.playerGender = femaleNames.has(child.name) ? 'female' : 'male'
    this.dynasty.spouseId = null
    this.dynasty.spouseName = null
    this.dynasty.spouseTrait = null
    this.dynasty.marriedGameDay = null
    this.dynasty.marriedLifeDay = null
    this.dynasty.spouseSatisfaction = 70
    this.dynasty.activeHeirId = child.id
    this.dynasty.dynastyBonusId = child.id
    this.pendingDecisions = this.pendingDecisions.filter((d) => d.type !== 'marriage_crisis') // eş artık yok
    this.dynasty.generation++
    this.dynasty.playerBornGameDay = lifeGameDay(this.gameTimeMs) // H3-01: hayat-günü
    this.dynasty.playerStartAge = SUCCESSION_START_AGE
    this.dynasty.lifespanNotified = false
    this.dynasty.pendingDeath = null
    this.recordChronicle('dynasty', '👑', `${child.name} imparatorluğu devraldı — ${this.dynasty.generation}. nesil`)
    this.triggerStoryBeat('succession')
    this.resetBaronLifeTracking()
    this.emit({ type: 'dynasty_update', kind: 'succession', name: child.name })
    this.emit({ type: 'story_beat', beatId: 'succession', text: `${prevName} emekli oldu. ${child.name} (${SUCCESSION_START_AGE} yaş) imparatorluğu devraldı.` })
    return true
  }

  playerAge(): number {
    return playerGameAge(this.gameTimeMs, this.dynasty)
  }

  hasPendingDeath(): boolean {
    return this.dynasty.pendingDeath !== null
  }

  needsSuccession(): boolean {
    return this.dynasty.pendingDeath !== null && this.successionCandidates().length > 0
  }

  canSuccessionNow(): boolean {
    return this.successionCandidates().length > 0
  }

  mortalityContext(): MortalityContext {
    const ipd = this.incomePerDay()
    const illegalIpd = this.illegalIncomePerDay()
    return {
      age: this.playerAge(),
      playerName: this.playerName,
      illegalHeat: this.illegalHeat,
      politicsLevel: this.empire.politics.level,
      illegalIncomeShare: ipd > 0 ? illegalIpd / ipd : 0,
      ownedBusinessCount: this.ownedBusinessTiers(),
      hasFootballClub: FOOTBALL_CLUB_IDS.some((id) => (this.producers[id] ?? 0) > 0),
      hasLab: (this.producers.ilac ?? 0) > 0 || (this.producers.nano ?? 0) > 0,
      hasLuxury: (this.producers.otel ?? 0) > 0 || (this.producers.uzay ?? 0) > 0,
      trait: activeDynastyTrait(this.dynasty),
      totalEarned: this.totalEarned,
      difficulty: this.difficulty,
    }
  }

  setDifficulty(id: 'easy' | 'normal' | 'hard'): void {
    this.difficulty = id
    this.difficultyChosen = true
    if (id === 'easy' && this.totalEarned === 0 && this.ipoCount === 0) {
      const before = this.money
      this.money = Math.max(this.money, 2000)
      if (this.money > before) this.recordMoneyTx(this.money - before, 'credit', 'misc', false, { kind: 'difficulty' })
    }
  }

  estimatedYearsRemaining(): number {
    return estimatedYearsRemaining(this.mortalityContext())
  }

  activeMortalityRisks(): MortalityRiskDisplay[] {
    return mortalityRiskDisplay(this.mortalityContext())
  }

  private tickMortality(): void {
    if (this.dynasty.pendingDeath) return

    const ctx = this.mortalityContext()
    const age = ctx.age

    if (age >= 50 && !this.seenStoryBeats.has('mortality_midlife')) {
      this.triggerStoryBeat('mortality_midlife')
    }
    if (age >= 70 && !this.seenStoryBeats.has('mortality_senior')) {
      this.triggerStoryBeat('mortality_senior')
    }
    if (totalDailyMortalityRisk(ctx) >= 0.002 && !this.seenStoryBeats.has('mortality_high_risk')) {
      this.triggerStoryBeat('mortality_high_risk')
    }

    const outcome = rollDailyMortality(ctx)
    if (!outcome) return

    this.dynasty.pendingDeath = {
      causeId: outcome.causeId,
      age: outcome.age,
      message: outcome.message,
    }

    const record = this.finalizeBaronOnDeath(outcome.label, outcome.emoji, outcome.causeId)
    // Miras puanı hesapla ve biriktir
    const newLegacyScore = calculateLegacyScore(
      this.baronLifePeakNetWorth,
      this.dynasty.generation,
      this.ipoCount,
      this.victoriesUnlocked.length,
    )
    this.legacyScore += newLegacyScore
    this.dynasty.accumulatedLegacyScore = (this.dynasty.accumulatedLegacyScore ?? 0) + newLegacyScore
    const { title: publicTitle, emoji: publicEmoji } = publicMemoryTitle(this.reputation)
    this.emit({ type: 'baron_eulogy', record, hasHeir: this.dynasty.children.length > 0 })
    this.emit({
      type: 'baron_legacy_card',
      peakNetWorth: this.baronLifePeakNetWorth,
      generation: this.dynasty.generation,
      ipoCount: this.ipoCount,
      reputation: this.reputation,
      legacyScore: this.legacyScore,
      publicTitle,
      publicEmoji,
    })
    this.emit({
      type: 'player_death',
      age: outcome.age,
      causeId: outcome.causeId,
      emoji: outcome.emoji,
      label: outcome.label,
      message: outcome.message,
      hasHeir: this.dynasty.children.length > 0,
    })
  }

  /**
   * Mirasçısız ölümde kesilen para. Hanedan sigortası (ins_dynasty_desc: "mirasçısız
   * ölümde %50 varlık korunur") bu kaybı yarıya indirir. Salt-okunur.
   */
  heirlessDeathPenalty(): number {
    const base = Math.floor(this.money * 0.15)
    return this.insurance.dynasty ? Math.floor(base * 0.5) : base
  }

  /** Mirasçısız ölümden sonra yönetime dönülen yaş (ölüm yaşı −8, en az başlangıç yaşı). Kart ve uygulama aynı sayıyı kullanır. */
  heirlessRestartAge(): number {
    const death = this.dynasty.pendingDeath
    return Math.max(PLAYER_START_AGE, (death ? death.age : this.playerAge()) - 8)
  }

  resolveDeathWithoutHeir(): boolean {
    const death = this.dynasty.pendingDeath
    if (!death) return false
    const penalty = this.heirlessDeathPenalty()
    const restartAge = this.heirlessRestartAge()
    this.debitMoney(penalty, { source: 'expense', metadata: { kind: 'death_penalty' } })
    this.dynasty.pendingDeath = null
    this.dynasty.playerBornGameDay = lifeGameDay(this.gameTimeMs) // H3-01: hayat-günü
    this.dynasty.playerStartAge = restartAge
    this.resetBaronLifeTracking()
    this.emit({
      type: 'story_beat',
      beatId: 'death_no_heir',
      text: `Mirasçı yoktu — aile avukatları imparatorluğu kurtardı.${penalty > 0 ? ` ${formatMoney(penalty)} harcandı.` : ''} ${this.dynasty.playerStartAge} yaşında yeniden yönetime geçtin.`,
    })
    this.emit({ type: 'money_changed' })
    return true
  }

  dynastyCostMult(): number {
    return traitCostMult(activeDynastyTrait(this.dynasty)) * (1 - empirePoliticsCostDiscount(this.empire.politics))
  }

  /**
   * Stres/wellbeing fiyatlarının dayandığı "ekonomi ölçüsü": pasif gelir + işin
   * günlük kazancı (maaş + aksiyonlar ≈ 1.5× maaş). Salt-okunur.
   */
  wellbeingEconomyIncome(): number {
    const wage = this.career.isEntrepreneur ? 0 : dailyCareerWage(this.career)
    return this.incomePerDay() + wage * 1.5
  }

  /** Bir wellbeing aktivitesinin güncel fiyatı (UI `act.cost` ile aynı sayı). */
  wellbeingCost(id: WellbeingActivityId): number {
    return WELLBEING_ACTIVITIES.find((a) => a.id === id)?.cost ?? 0
  }

  incomePerDay(): number {
    // perf: pasif çarpan tüm firmalar için aynıdır; bir hesap boyunca bir kez hesaplanır (iç içe çağrılarda yeniden kullanılır).
    if (this.incomeScopePassive !== null) return this.sumIncomePerDay()
    this.incomeScopePassive = this.passiveMultiplier()
    try {
      return this.sumIncomePerDay()
    } finally {
      this.incomeScopePassive = null
    }
  }

  private sumIncomePerDay(): number {
    return PRODUCERS.reduce((sum, p) => sum + this.producerIncome(p), 0) + this.dynastyPassiveIncome + this.characterIncomeDailyBonus
  }

  /** Oyun günü bazlı pasif gelir; gerçek saniyeye çevrim GameClock üzerinden yapılır. */
  passiveIncomePerSecond(): number {
    return this.incomePerDay()
  }

  /** Bir adet daha alınca eklenecek pasif gelir (kart/ROI için) */
  marginalProducerIncome(def: ProducerDef, count = 1): number {
    const owned = this.producers[def.id] ?? 0
    if (owned > 0) {
      return (this.producerIncome(def) / owned) * count
    }
    let mult = 1
    for (const uid of this.purchasedUpgrades) {
      const u = UPGRADE_BY_ID.get(uid)
      if (u?.effect === 'producer_mult' && u.producerId === def.id) mult *= u.value
    }
    mult *= 1 + producerSynergyBonus(def.id, this.producers) * researchSynergyMultiplier(this.research) * this.weeklySynergyMult()
    mult *= this.weeklyProducerBonus(def.id)
    mult *= tierEfficiencyMultFor(this.tierEfficiency[def.tier] ?? 0)
    if (def.illegal) mult *= traitIllegalMult(activeDynastyTrait(this.dynasty))
    if (def.illegal) mult *= personalityIllegalMult(this.personality)
    mult *= this.marketNewsProducerMult(def.id)
    mult *= spouseProducerBonus(this.dynasty, def.id, hasNode(this.prestigeTree, 'dynasty_1'))
    if (def.illegal) mult *= illegalIncomeBonus(this.undergroundTree)
    if (def.category === 'dark') {
      mult *= empireDarkProductionMult(this.empire.darkIndustry, this.gameTimeMs)
    }
    if (def.category === 'sport') {
      const club = this.empire.football.find((c) => c.clubId === def.id)
      if (club) mult *= empireFootballIncomeMult(club)
      mult *= researchFootballBonus(this.research)
      mult *= 1 + this.heirCareerEffects().footballIncome
    }
    mult *= 1 + this.firmMaxedBonus(def.id)
    return scaledBaseIncome(def.baseIncome, def) * count * mult * this.passiveMultiplier()
  }

  /**
   * v4 dikkat listesi: yalnız ŞU AN eylem gerektiren işler (ödül talep, karar, kriz, teklif, firma
   * alım/yükseltme, kariyer, departman, şehir, IPO). Boş liste = kırmızı nokta yok.
   * Ödül koşulları ödül kuyruğuyla aynıdır (countClaimables ile tutarlı).
   */
  attentionItems(): AttentionItem[] {
    const out: AttentionItem[] = []
    const add = (id: string, tab: AttentionTab, kind: string, extra: { sub?: string; count?: number } = {}): void => {
      out.push({ id, tab, kind, ...extra })
    }

    // Ödüller (v4: talep edilmemiş her ödül burada; ödül merkezinin sayısı bu CLAIM öğelerinin sayısıdır)
    if (this.hasPendingOfflineReward()) add('offline', 'home', 'reward_offline')
    if (this.hasPendingComeback()) add('comeback', 'home', 'reward_comeback')
    if (this.hasPendingBankruptcyRecovery()) add('bankruptcy', 'home', 'reward_bankruptcy')
    for (const b of this.pendingBoosts) add(`boost:${b.id}`, 'home', 'reward_boost', { sub: b.id })
    for (const m of this.missions ?? []) if (!m.claimed && m.progress >= m.target) add(`mission:${m.id}`, 'home', 'reward_mission')
    // Günlük ödül: UI yalnız kanca koşulu (kariyer/işletme + oynama süresi) sağlanınca gösterir; aynı koşul.
    if (this.canShowDailyRewardPrompt() && this.canClaimDaily()) add('daily', 'home', 'reward_daily')
    if (!this.dailyGoalClaimed && this.dailyGoalEarned >= this.dailyGoalTarget()) add('daily_goal', 'home', 'reward_daily_goal')
    this.ensureWeekly()
    if (!this.weekly.claimed && this.weekly.progress >= this.weekly.target) add('weekly', 'home', 'reward_weekly')
    if (this.hasClaimableCampaignReward()) add('campaign', 'home', 'reward_campaign')
    if (this.hasClaimableSeasonReward()) add('season', 'home', 'reward_season')
    for (const d of DEPARTMENTS) if (this.departmentTaskReady(d.id)) add(`dept:${d.id}`, 'empire', 'reward_department', { sub: d.id })
    // Her sandık bileti ayrı öğe (sayaç = bilet sayısı; DOT-10)
    for (let i = 0; i < this.chestTickets; i++) add(`chest:${i}`, 'home', 'reward_chest')
    if (this.luckyChestReady) add('chest:lucky', 'home', 'reward_chest')

    // Günlük plan görevleri ve tamamlama bonusu (claimDailyTask / claimDailyCompletionBonus ile aynı koşullar)
    this.ensureDailyPlan()
    const plan = this.dailyPlan!
    for (const id of plan.taskIds) {
      const def = TASK_DEFS.find((d) => d.id === id)
      if (def && !plan.claimed.includes(id) && (plan.progress[id] ?? 0) >= def.target) add(`daily_task:${id}`, 'home', 'reward_daily_task', { sub: id })
    }
    if (!plan.completionBonusClaimed && plan.taskIds.length === 4 && plan.taskIds.every((id) => plan.claimed.includes(id))) {
      add('daily_bonus', 'home', 'reward_daily_bonus')
    }

    // Teklif, olay, karar, kriz
    if (this.pendingRivalOffer) add('rival_offer', 'empire', 'rival_offer', { sub: 'rivals' })
    for (const e of this.activeRivalEvents) add(`rival:${e.id}`, 'empire', 'rival_event', { sub: 'rivals' })
    // Düşman (mentor rakibi): etkisi > 0 iken karar bekler (DOT-09). Etkisi 0 ise (yok / çözüldü) öğe yok.
    if (this.mentorEnemy.enemyId && !this.mentorEnemy.enemyResolved && enemyIncomePenalty(this.mentorEnemy) < 1) {
      add(`enemy:${this.mentorEnemy.enemyId}`, 'empire', 'enemy', { sub: 'rivals' })
    }
    for (const d of this.pendingDecisions) {
      if (d.type === 'marriage_crisis') add(`marriage:${d.spouseId}`, 'life', 'marriage_crisis')
      else if (d.type === 'age_milestone') add(`age:${d.age}`, 'life', 'age_milestone')
      else if (d.type === 'annual_summary') add(`year:${d.year}`, 'life', 'annual_summary')
    }
    // Bekleyen yaşam olayı: tetiklendi ama seçim kaydı yok (RefNotificationBridge ile aynı kural). Ertelenmiş
    // (park) karar UI durumudur; motor bu olayın hâlâ bekletildiğini bilir, o yüzden öğe burada kalır.
    const lastLifeChoice = new Map<string, number>()
    for (const r of this.eventChoiceHistory) lastLifeChoice.set(r.eventId, Math.max(lastLifeChoice.get(r.eventId) ?? -1, r.gameDay))
    const pendingLifeEvents = new Set<string>()
    for (const e of this.lifeEvents) if ((lastLifeChoice.get(e.eventId) ?? -1) < e.seenAtGameDay) pendingLifeEvents.add(e.eventId)
    for (const eventId of pendingLifeEvents) add(`life:${eventId}`, 'life', 'life_event')
    for (const c of this.dynasty.children) if (this.childCrisisInfo(c.id).active) add(`child:${c.id}`, 'life', 'child_crisis', { sub: c.id })
    if (this.ipoProgress().ready) add('ipo', 'market', 'ipo_ready')

    // Firmalar: yalnız geri dönüşü makul (≤ 30 gün) ve gerçekten yapılabilir hamleler
    if (this.firmsPurchaseUnlocked()) {
      const perDay = Math.max(1, this.incomePerDay())
      const worthIt = (gain: number, cost: number): boolean =>
        gain > 0 && cost / gain <= ATTENTION_FIRM_MAX_PAYBACK_DAYS && gain / perDay >= ATTENTION_FIRM_MIN_INCOME_GAIN
      // H2-10/H2-16: firma satırları geri ödeme süresine göre SIRALANIR — şeritteki ilk öneri "en iyi hamle" kartıyla çelişmez.
      const firmRows: { payback: number; id: string; kind: string; sub: string }[] = []
      for (const def of PRODUCERS) {
        if (def.illegal) continue
        const owned = this.producers[def.id] ?? 0
        if (owned > 0 && this.producerLevel(def.id) < FIRM_MAX_LEVEL) {
          const cost = this.firmLevelUpCostFor(def)
          if (this.money >= cost) {
            const lv = this.firmLevelUpStatus(def)
            const gain = lv.nextIncome - lv.currentIncome
            if (worthIt(gain, cost)) firmRows.push({ payback: cost / gain, id: `firm_lvl:${def.id}`, kind: 'firm_levelup', sub: def.id })
          }
        }
        if (this.producerUnitsLeft(def.id) > 0 && isProducerUnlocked(def, this.totalEarned, this.forcedUnlocks, this.ipoCount)) {
          const cost = this.producerCostFor(def, owned, 1)
          // Aynı kapı buyProducer'da: siyasi firma itibar 30 altında açılmaz (öneri de gösterilmez).
          const buyGain = this.producerIncomeBuyDelta(def, 1)
          if (this.money >= cost && !this.politicsFirmGated(def, owned) && worthIt(buyGain, cost)) {
            firmRows.push({ payback: cost / buyGain, id: `firm_buy:${def.id}`, kind: 'firm_buy', sub: def.id })
          }
        }
      }
      firmRows.sort((a, b) => a.payback - b.payback)
      for (const r of firmRows) add(r.id, 'firms', r.kind, { sub: r.sub })
    }

    // Menajer: boşta (yedekte) bir menajer + onu gerçekten kazandıracak menajersiz sahip olunan firma = yapılabilir iş.
    if (this.firmsPurchaseUnlocked()) {
      for (const hm of this.namedManagers) {
        if (this.namedManagerAssignedFirm(hm.id) || !namedManagerDef(hm.id)) continue
        const fits = PRODUCERS.some((p) => (this.producers[p.id] ?? 0) > 0 && !this.firmManagerAssignments[p.id] && (() => {
          const st = this.managerHireStatus(p.id, hm.id)
          return st.canHire && st.netDailyDelta > 0
        })())
        if (fits) add(`mgr_idle:${hm.id}`, 'firms', 'manager_idle', { sub: hm.id })
      }
    }

    // Kariyer
    const c = this.career
    // "İş seç" yalnız firma alımı hâlâ kilitliyken eylem gerektirir; firması olan (işten ayrılmış) oyuncuda iş isteğe bağlıdır.
    if (c.jobId == null && !c.isEntrepreneur) {
      if (!this.firmsPurchaseUnlocked()) add('career_job', 'career', 'career_job')
    } else if (c.jobId != null && !c.isEntrepreneur) {
      // Patron modunda (jobId eski meslek olarak kalır) günlük kariyer hamlesi yoktur: satır yalan olur ve "Hepsini yap" boşa düşer.
      // Aynı gün kontrolü remainingCareerActions ile birebir (gün değiştiyse bugünkü kullanım sıfırdır).
      const usedToday = c.lastActionDay === gameDay(this.gameTimeMs) ? c.actionsUsedToday : []
      const unused = BINDABLE_CAREER_ACTION_IDS.filter((id) => !usedToday.includes(id)).length
      if (unused > 0) add('career_actions', 'career', 'career_action', { count: unused })
    }

    // İmparatorluk: departman ve şehir (makul harcama sınırı ≤ max(50k, 30 günlük gelir))
    const empireCap = Math.max(50_000, this.incomePerDay() * 30)
    for (const city of buildCityPath(this.country)) {
      if (this.cities.unlocked.includes(city.id)) continue
      if (this.cityUnlockStatus(city.id).ok && this.cityUnlockCost(city) <= empireCap) {
        add(`city:${city.id}`, 'empire', 'city_unlock', { sub: city.id })
      }
    }
    // Şube önerisi (SUGGEST): geri ödemesi makul, gelire anlamlı katkı veren, şimdi alınabilir en iyi şube.
    if (this.firmsPurchaseUnlocked()) {
      const bm = this.bestBranchMove()
      if (bm) add(`city_branch:${bm.cityId}:${bm.producerId}`, 'empire', 'city_branch', { sub: `${bm.cityId}:${bm.producerId}` })
    }
    for (const d of DEPARTMENTS) {
      const lvl = this.departments[d.id] ?? 0
      if (lvl >= DEPARTMENT_MAX_LEVEL) continue
      const cost = this.departmentUpgradeCostFor(d.id)
      if (this.money >= cost && cost <= empireCap) add(`dept_up:${d.id}`, 'empire', 'department_upgrade', { sub: d.id })
    }
    return out
  }

  /** Siyasi firma itibar kapısı (buyProducer ile aynı kural): ilk alım, itibar 30 altındayken kapalı. */
  politicsFirmGated(def: ProducerDef, owned: number): boolean {
    return def.category === 'politics' && owned === 0 && reputationPoliticsBlocked(this.reputation)
  }

  /** @deprecated v4: dokunma geliri kaldırıldı; her zaman 0. */
  clickIncomePerTap(): number {
    return 0
  }


  /** HUD için yuvarlanmış pasif hız — format titremesini önler */
  displayPassiveIncomePerSecond(): number {
    const v = this.passiveIncomePerSecond()
    if (v <= 0) return 0
    if (v < 100) return Math.round(v * 10) / 10
    if (v < 10_000) return Math.round(v)
    if (v < 1_000_000) return Math.round(v / 100) * 100
    if (v < 1_000_000_000) return Math.round(v / 10_000) * 10_000
    return Math.round(v / 1_000_000) * 1_000_000
  }

  /** @deprecated v4: dokunma geliri kaldırıldı; her zaman 0. */
  displayClickIncomePerTap(): number {
    return 0
  }

  /** Son penceredeki gerçek pasif hız — teorik ile karşılaştırma için */
  measuredPassivePerSecond(): number {
    const now = performance.now()
    const windowMs = 3000
    this.passiveRecent = this.passiveRecent.filter((x) => now - x.at < windowMs)
    if (this.passiveRecent.length === 0) return this.incomePerDay()
    const oldest = this.passiveRecent[0]!.at
    const spanSec = Math.max(0.5, (now - oldest) / 1000)
    const sum = this.passiveRecent.reduce((s, x) => s + x.amount, 0)
    return sum / spanSec
  }

  /** Son 3 sn'de cüzdana giren gerçek hız (pasif + tıklama + ödül) */
  measuredWalletPerSecond(): number {
    return this.measuredPassivePerSecond()
  }

  private recordPassiveEarned(amount: number, at: number): void {
    this.passiveRecent.push({ at, amount })
    if (this.passiveRecent.length > 40) {
      this.passiveRecent.splice(0, this.passiveRecent.length - 40)
    }
  }

  /** Firma, tamamlanmamış bir halka arz turu şartı yüzünden kilitli mi? (Eski kayıtlarda muaf tutulanlar kilitli sayılmaz.) */
  producerIpoLocked(def: ProducerDef): boolean {
    return (def.ipoRequirement ?? 0) > this.ipoCount && !this.forcedUnlocks.has('ipo:' + def.id)
  }

  unlockedProducers(): ProducerDef[] {
    return PRODUCERS.filter((p) => isProducerUnlocked(p, this.totalEarned, this.forcedUnlocks, this.ipoCount))
  }

  earlyUnlockProducer(id: string): boolean {
    const def = PRODUCER_BY_ID.get(id)
    if (!def || isProducerUnlocked(def, this.totalEarned, this.forcedUnlocks, this.ipoCount)) return false
    if (this.producerIpoLocked(def)) return false
    const cost = earlyUnlockCost(def)
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'early_unlock', firm: id } })
    this.forcedUnlocks.add(id)
    this.emit({ type: 'producer_unlocked', producerId: id })
    this.emit({ type: 'money_changed' })
    return true
  }

  ownedBusinessTiers(): number {
    return PRODUCERS.filter((p) => (this.producers[p.id] ?? 0) > 0).length
  }

  anyProducerOwned(): boolean {
    return PRODUCERS.some((p) => (this.producers[p.id] ?? 0) > 0)
  }

  addMoney(amount: number, countTotal = true): void {
    if (amount <= 0) return
    const prevLifetime = this.lifetimeTotalEarned
    this.money += amount
    this.recordPassiveEarned(amount, performance.now())
    this.trackDailyGoal(amount)
    if (this.isNight) this.nightEarningsSession += amount
    if (countTotal) {
      this.totalEarned += amount
      this.lifetimeTotalEarned += amount
      this.sessionEarned += amount
      this.updateMissionProgress('earn_money', amount)
      this.updateWeeklyProgress(amount)
      this.addSeasonXp(Math.floor(amount / 4500))
      this.emit({ type: 'money_changed' })
      this.checkMilestones(prevLifetime)
      this.checkRankUp()
      this.checkAchievements()
      this.syncCampaignProgress()
    } else {
      this.emit({ type: 'passive_income' })
    }
    this.trackBaronPeak()
  }

  // ── TUR14: açık para muhasebesi (kazanç vs transfer/borç) + hareket geçmişi ──
  moneyTransactions: MoneyTransaction[] = []
  private moneyTxCounter = 0
  /** Oturum içi toplam başarı ödemesi (talep satırlarının başarı tutarını ölçmek için; kayda girmez). */
  achievementPaidTotal = 0

  private recordMoneyTx(amount: number, direction: 'credit' | 'debit', source: MoneySource, countsAsEarned: boolean, metadata?: Record<string, string | number>): void {
    this.moneyTxCounter++
    this.moneyTransactions.push({
      id: `tx${this.moneyTxCounter}`,
      gameDay: gameDay(this.gameTimeMs),
      amount: Math.round(amount),
      direction,
      source,
      labelKey: moneySourceLabelKey(source),
      countsAsEarned,
      balanceAfter: Math.round(this.money),
      metadata,
    })
    if (this.moneyTransactions.length > MONEY_TX_LIMIT) {
      this.moneyTransactions.splice(0, this.moneyTransactions.length - MONEY_TX_LIMIT)
    }
  }

  /** Saf para ekleme — yalnız money += (kazanç/günlük hedef/passive izlemesi YOK).
   *  Transfer/borç ana parası için kullanılır. */
  private addMoneyRaw(amount: number): void {
    if (amount <= 0) return
    this.money += amount
    this.emit({ type: 'money_changed' })
    this.trackBaronPeak()
  }

  /**
   * AÇIK para girişi API'si. `countsAsEarned` zorunlu — varsayılan yok.
   * `earnedAmount` verilirse yalnız o kısım gerçek kazanç sayılır (totalEarned),
   * kalan kısım transfer olarak eklenir (örn. hisse satışında ana para + kâr).
   */
  creditMoney(amount: number, opts: { source: MoneySource; countsAsEarned: boolean; earnedAmount?: number; metadata?: Record<string, string | number> }): void {
    if (amount <= 0) return
    const earned = opts.earnedAmount != null ? Math.max(0, Math.min(amount, opts.earnedAmount)) : (opts.countsAsEarned ? amount : 0)
    const transfer = amount - earned
    if (earned > 0) this.addMoney(earned, true)   // tam kazanç pipeline'ı
    if (transfer > 0) this.addMoneyRaw(transfer)  // saf transfer
    this.recordMoneyTx(amount, 'credit', opts.source, earned > 0, opts.metadata)
  }

  /** Yaşam olayı / karar sonucu para farkı: + ise kazanç değil transfer olarak
   *  kredi, - ise gider olarak borç; her iki yön de deftere yazılır. */
  private applyEventMoneyDelta(delta: number, kind: string): void {
    if (delta > 0) this.creditMoney(delta, { source: 'life_event', countsAsEarned: false, metadata: { kind } })
    else if (delta < 0) {
      // COMFORT-21 / ENG-11: rastgele olay kaybı eldeki nakdin %40'ını geçmez (küçük oyuncu bir trafik
      // cezasıyla sıfırlanmasın; sabit tutarlı olaylar nakdi aşıp sessizce kırpılmasın).
      const capped = -this.lifeEventMoneyEffect(delta)
      if (capped > 0) this.debitMoney(capped, { source: 'life_event', metadata: { kind } })
    }
  }

  /**
   * Yaşam olayı para etkisinin GERÇEK karşılığı (V4 LS-02): pozitif olduğu gibi; negatif olan eldeki
   * nakdin %40'ını geçemez. Önizleme ve tahsilat bu tek fonksiyondan okur, sayılar birbirinden ayrışmaz.
   */
  lifeEventMoneyEffect(delta: number): number {
    if (delta >= 0) return delta
    return -Math.min(-delta, Math.floor(Math.max(0, this.money) * RANDOM_LOSS_CASH_FRACTION))
  }

  /**
   * Bir yaşam olayı seçeneğinin GERÇEKTE uygulanacak etkileri (V4 LS-02/LS-04): para (üst sınır uygulanmış),
   * itibar (gazeteci koruması dahil), stres (beceri çarpanlı), sağlık. Karar kartı ve sonuç satırı bunu okur.
   */
  lifeEventChoiceEffect(eventId: LifeEventId, choiceId: string): {
    moneyDelta: number; moneyCapped: boolean; reputationDelta: number; stressDelta: number; healthDelta: number; hasRisk: boolean
    /** İkinci katman zar (örn. "Torpil yap"): şans ve iki sonucun GERÇEK etkisi (kayıp para, seçim bedeli düşüldükten sonraki nakde göre sınırlı). */
    risk: { chance: number; winMoney: number; winRep: number; lossMoney: number; lossRep: number } | null
  } | null {
    const def = LIFE_EVENTS.find((e) => e.id === eventId)
    const choice = def?.choices.find((c) => c.id === choiceId)
    if (!choice) return null
    const moneyDelta = this.lifeEventMoneyEffect(choice.moneyDelta)
    const reputationDelta = choice.reputationDelta < 0 && torpilMediaProtect(this.torpil)
      ? Math.ceil(choice.reputationDelta * 0.5)
      : choice.reputationDelta
    const stressDelta = choice.stressDelta > 0
      ? choice.stressDelta * skillEventStressMult(this.playerSkills)
      : choice.stressDelta
    return {
      moneyDelta,
      moneyCapped: choice.moneyDelta < 0 && moneyDelta > choice.moneyDelta,
      reputationDelta,
      stressDelta,
      healthDelta: choice.healthDelta ?? 0,
      hasRisk: !!choice.riskOutcome,
      risk: choice.riskOutcome ? (() => {
        const r = choice.riskOutcome!
        const after = Math.max(0, this.money + moneyDelta)
        const loss = r.lossMoneyDelta < 0 ? -Math.min(-r.lossMoneyDelta, Math.floor(after * RANDOM_LOSS_CASH_FRACTION)) : r.lossMoneyDelta
        return { chance: r.winChance, winMoney: r.winMoneyDelta, winRep: r.winReputationDelta, lossMoney: loss, lossRep: r.lossReputationDelta }
      })() : null,
    }
  }

  /** AÇIK para çıkışı API'si — totalEarned'e dokunmaz, hareket olarak kaydeder. */
  debitMoney(amount: number, opts: { source: MoneySource; metadata?: Record<string, string | number> }): void {
    if (amount <= 0) return
    // ENG-11: kasadan gerçekten çıkan tutarı deftere yaz (nakit yetmediğinde nominal tutar yazılıp geçmiş şişiyordu).
    const deducted = Math.min(amount, Math.max(0, this.money))
    this.money = Math.max(0, this.money - amount)
    this.emit({ type: 'money_changed' })
    if (deducted > 0) this.recordMoneyTx(deducted, 'debit', opts.source, false, opts.metadata)
  }

  private trackBaronPeak(): void {
    if (this.peakTrackingDeferred) return
    const nw = this.financeNetWorth()
    if (nw > this.baronLifePeakNetWorth) this.baronLifePeakNetWorth = nw
  }

  ensureDailyGoal(): void {
    const day = dailyGoalDayKey()
    if (this.dailyGoalDay !== day) {
      this.dailyGoalDay = day
      this.dailyGoalEarned = 0
      this.dailyGoalClaimed = false
      this.refreshDailyGoalSnapshots()
    }
  }

  private refreshDailyGoalSnapshots(): void {
    const ipd = this.incomePerDay()
    this.dailyGoalTargetSnapshot = scaledDailyGoalTarget(ipd)
    this.dailyGoalRewardSnapshot = Math.max(200, Math.floor(ipd * 0.22))
  }

  private trackDailyGoal(amount: number): void {
    this.ensureDailyGoal()
    const target = this.dailyGoalTarget()
    const bucketBefore = Math.floor(this.dailyGoalEarned / Math.max(1, target / 10))
    this.dailyGoalEarned += amount
    const bucketAfter = Math.floor(this.dailyGoalEarned / Math.max(1, target / 10))
    if (bucketBefore !== bucketAfter || this.dailyGoalEarned >= target) {
      this.emit({ type: 'daily_goal_updated', earned: this.dailyGoalEarned, target })
    }
  }

  claimDailyGoalReward(): number {
    this.ensureDailyGoal()
    const target = this.dailyGoalTarget()
    if (this.dailyGoalClaimed || this.dailyGoalEarned < target) return 0
    this.dailyGoalClaimed = true
    const reward = this.dailyGoalRewardPreview()
    this.creditMoney(reward, { source: 'reward', countsAsEarned: true, metadata: { kind: 'daily_goal' } })
    this.emit({ type: 'daily_goal_updated', earned: this.dailyGoalEarned, target })
    return reward
  }

  /**
   * Halka arz ölçüsü: ömür boyu toplam kazanç (+ eski kayıt dengesi). Satın alma/satışla ve harcamayla
   * DÜŞMEZ, oynanamaz (net servet harcamayla azalabilir, bu yüzden kullanılmaz).
   */
  ipoValue(): number {
    return this.totalEarned + this.ipoOffset
  }

  ipoProgress(): { current: number; target: number; pct: number; ready: boolean } {
    const target = ipoThreshold(this.ipoCount)
    const current = this.ipoValue()
    return {
      current,
      target,
      pct: Math.min(100, (current / target) * 100),
      ready: canPrestige(current, this.ipoCount),
    }
  }

  getProducerBreakdown(id: string): ProducerBreakdown | null {
    const def = PRODUCER_BY_ID.get(id)
    if (!def) return null
    const owned = this.producers[id] ?? 0
    const lines: { label: string; value: string }[] = []
    const unitBase = scaledBaseIncome(def.baseIncome, def)
    const base = unitBase * owned
    lines.push({ label: 'Temel gelir', value: formatIncomeRate(base) })

    let prodMult = 1
    for (const uid of this.purchasedUpgrades) {
      const u = UPGRADE_BY_ID.get(uid)
      if (u?.effect === 'producer_mult' && u.producerId === id) prodMult *= u.value
    }
    if (prodMult > 1) lines.push({ label: 'Yükseltme', value: `x${prodMult}` })

    const syn = producerSynergyBonus(id, this.producers) * researchSynergyMultiplier(this.research) * this.weeklySynergyMult()
    if (syn > 0) lines.push({ label: 'Sinerji', value: `+${Math.round(syn * 100)}%` })

    if (hasManager(this.managers, id)) lines.push({ label: 'Yönetici', value: '+25%' })

    const weekly = this.weeklyProducerBonus(id)
    if (weekly > 1) lines.push({ label: 'Haftalık etkinlik', value: `x${weekly.toFixed(1)}` })

    const global = this.passiveMultiplier()
    if (global > 1) lines.push({ label: 'Global çarpan', value: `x${global.toFixed(2)}` })

    return {
      name: def.name,
      owned,
      basePerUnit: unitBase,
      lines,
      totalPerDay: this.producerIncome(def),
    }
  }

  /**
   * H1-12 — Oyuncu rütbesinin TEK KAYNAĞI: toplam kazanç (`totalEarned`, yalnızca artar) üzerinden
   * PlayerRank basamakları. Başlık/terfi/Kariyer/Profil hepsi bunu okur; harcama veya menajer ücreti
   * rütbeyi asla düşürmez. `label` = "🏪 İşletmeci". Eski net-değer ("Esnaf") ladder'ı artık başlık için kullanılmaz.
   */
  playerRank(): { index: number; id: string; name: string; emoji: string; label: string; pct: number; next: { id: string; name: string; emoji: string; label: string; minEarned: number } | null; earned: number } {
    const rp = rankProgress(this.totalEarned)
    const cur = rp.current
    const nm = rankName(cur)
    return {
      index: PLAYER_RANKS.indexOf(cur),
      id: cur.id,
      name: nm,
      emoji: cur.emoji,
      label: `${cur.emoji} ${nm}`,
      pct: Math.round(rp.pct),
      earned: this.totalEarned,
      next: rp.next ? { id: rp.next.id, name: rankName(rp.next), emoji: rp.next.emoji, label: `${rp.next.emoji} ${rankName(rp.next)}`, minEarned: rp.next.minEarned } : null,
    }
  }

  private lastRankIndex = 0
  private checkRankUp(): void {
    const idx = PLAYER_RANKS.indexOf(currentRank(this.totalEarned))
    if (idx > this.lastRankIndex) {
      this.lastRankIndex = idx
      const r = this.playerRank()
      this.emit({ type: 'rank_up', index: r.index, id: r.id, name: r.name, emoji: r.emoji, label: r.label })
    }
  }

  private checkMilestones(prevLifetime: number): void {
    for (const threshold of MILESTONE_THRESHOLDS) {
      if (prevLifetime < threshold && this.lifetimeTotalEarned >= threshold) {
        if (!this.milestonesReached.includes(threshold)) {
          this.milestonesReached.push(threshold)
          this.emit({ type: 'milestone_reached', amount: threshold })
        }
      }
    }
  }

  private updateWeeklyProgress(amount: number): void {
    this.ensureWeekly()
    if (this.weekly.claimed) return
    this.weekly.progress = Math.min(this.weekly.target, this.weekly.progress + amount)
    this.emit({ type: 'weekly_updated', progress: this.weekly.progress, target: this.weekly.target })
  }

  /** @deprecated v4: dokunma kaldırıldı. Yalnız ölü UI kodunun derlenmesi için; hiçbir şey yapmaz. */
  click(_x: number, _y: number): void {}

  canAfford(cost: number): boolean {
    return this.money >= cost
  }

  spendMoney(cost: number, kind = 'spend'): void {
    this.debitMoney(cost, { source: 'expense', metadata: { kind } })
  }

  /** Firma maliyetine uygulanan çarpan zinciri (indirim/itibar/kişilik...). producerCostFor ve servet değerlemesi AYNI zinciri kullanır. */
  private applyProducerCostChain(raw: number): number {
    const efficiencyDiscount = researchEfficiencyBonus(this.research)
    const bgCostDiscount = backgroundDef(this.characterBackground)?.costDiscount ?? 0
    const lojistikDiscount = lojistikCostReduction(this.departments['lojistik'] ?? 0)
    return Math.floor(
      raw
        * (1 - producerCostDiscount(this.prestigeTree))
        * (1 - efficiencyDiscount)
        * (1 - bgCostDiscount)
        * (1 - lojistikDiscount)
        * this.dynastyCostMult()
        * reputationCostMult(this.reputation)
        * personalityCostMult(this.personality)
        * skillCostMult(this.playerSkills)
        * friendshipCostMult(this.friendships)
        * mentorCostMult(this.mentorEnemy),
    )
  }

  producerCostFor(def: ProducerDef, owned: number, count = 1): number {
    const raw = producerCost(def, owned, count)
    let cost = this.applyProducerCostChain(raw)
    const cal = activeCalendarEvents()
    const monday = cal.find((e) => e.id === 'monday_market')
    const dayKey = localDayKey()
    if (monday?.firstPurchaseDiscount && this.calendarPurchaseDay !== dayKey && owned === 0) {
      cost = Math.floor(cost * (1 - monday.firstPurchaseDiscount))
    }
    const torpilDisc = torpilBusinessDiscount(this.torpil)
    if (torpilDisc > 0) cost = Math.floor(cost * (1 - torpilDisc))
    return cost
  }

  /** v4: firma azami birim sayısı. */
  producerMaxUnits(id: string): number {
    const def = PRODUCER_BY_ID.get(id)
    return def ? maxUnitsFor(def) : 0
  }

  /** v4: bu firmaya kalan alınabilir birim (eski kayıtta sahip olunan fazla birimler yok sayılır → 0). */
  producerUnitsLeft(id: string): number {
    return Math.max(0, this.producerMaxUnits(id) - (this.producers[id] ?? 0))
  }

  /** v4: firma maksimumda mı (sahip olunan adet azami adede ulaşmış ya da aşmış). */
  isProducerMaxed(id: string): boolean {
    return this.producerMaxUnits(id) > 0 && this.producerUnitsLeft(id) === 0
  }

  /** v4: maksimum firmanın kalıcı gelir çarpanı bonusu (0 ya da FIRM_MAXED_INCOME_BONUS). */
  firmMaxedBonus(id: string): number {
    return this.isProducerMaxed(id) ? FIRM_MAXED_INCOME_BONUS : 0
  }

  /** v4: maksimuma kadar, bakiyenin yettiği en çok birim sayısı (gerçek satın alma maliyetiyle aynı hesap). */
  countMaxAffordable(id: string): number {
    const def = PRODUCER_BY_ID.get(id)
    if (!def) return 0
    const owned = this.producers[id] ?? 0
    const left = this.producerUnitsLeft(id)
    let n = 0
    while (n < left && this.producerCostFor(def, owned, n + 1) <= this.money) n++
    return n
  }

  buyProducer(id: string, count = 1): boolean {
    this.ensureDailyPlan()
    const def = PRODUCER_BY_ID.get(id)
    if (!def || !isProducerUnlocked(def, this.totalEarned, this.forcedUnlocks, this.ipoCount)) return false
    // Erken oyun kariyer kilidi: ilk firmayı satın almadan önce kariyere girilmeli.
    // (Zaten firma sahibi / girişimci / eski save'ler kilitsiz — bu yalnız ilk alımı geciktirir.)
    if (!this.firmsPurchaseUnlocked()) return false
    const owned = this.producers[id] ?? 0
    // v4: azami adet — fazlası alınmaz, yalnız alınan kadar ödenir.
    count = Math.min(Math.floor(count), this.producerUnitsLeft(id))
    if (count <= 0) return false
    const hadAnyBusiness = this.hasAnyBusiness()
    if (this.politicsFirmGated(def, owned)) {
      this.emit({ type: 'loan_denied', reason: 'Siyasi işletme kapalı — itibarın çok düşük (min 30)' })
      return false
    }
    const cost = this.producerCostFor(def, owned, count)
    if (!this.canAfford(cost)) return false
    const dayKey = localDayKey()
    if (owned === 0 && activeCalendarEvents().some((e) => e.id === 'monday_market')) {
      this.calendarPurchaseDay = dayKey
    }
    this.money -= cost
    this.recordMoneyTx(cost, 'debit', 'firm_buy', false, { firm: id, count })
    this.recordUnitPurchase(def, owned, count, cost)
    this.producers[id] = owned + count
    if (owned + count >= maxUnitsFor(def) && !this.firmMaxedSeen[id]) {
      this.firmMaxedSeen[id] = true
      this.emit({ type: 'firm_maxed', producerId: id, bonus: FIRM_MAXED_INCOME_BONUS })
    }
    if (!hadAnyBusiness) this.firstBusinessPlayTimeMs = this.playTimeMs
    this.businessesBoughtSession += count
    this.updateMissionProgress('buy_business', count)
    if (!this.codexUnlockDates[id]) {
      this.codexUnlockDates[id] = todayKey()
    }
    if (def.illegal) {
      this.addReputation(reputationFromIllegalBusiness() * count)
      if (!this.seenStoryBeats.has('illegal_first')) {
        this.triggerStoryBeat('illegal_first')
      }
    } else {
      this.addReputation(reputationFromLegalBusiness() * count)
    }
    if (owned === 0) {
      this.recordChronicle('business', def.emoji, fmt('chronicle_business_founded_fmt', { name: producerName(def) }))
    }
    this.addGazette(headlinePurchase(this.playerName, producerName(def), owned + count), 'player')
    // Yalnız eşik aşıldığı alımda (her alımda değil) ve şube açılabilecek açık şehir varsa.
    if (owned < BRANCH_MIN_UNITS && (this.producers[id] ?? 0) >= BRANCH_MIN_UNITS && branchEligible(def)) {
      this.addGazette(fmt('gz_franchise_ready', { name: this.playerName.trim() || 'Baron', firm: producerName(def), count: String(BRANCH_MIN_UNITS) }), 'player')
    }
    if (this.hasCodexLegalComplete()) {
      this.awardBadge('codex_legal')
      this.triggerStoryBeat('codex_legal')
    }
    if (this.hasCodexAllComplete()) {
      this.awardBadge('codex_all')
    }
    syncEmpireFromProducers(this.empire, this.producers)
    this.emit({ type: 'purchase' })
    this.emit({ type: 'money_changed' })
    this.checkAchievements()
    this.syncCampaignProgress()
    this.checkVictoryConditions()
    this.checkWorldStage()
    this.recordDailyEvent('firm_bought')
    return true
  }

  /** v4: bakiye ve kalan kapasitenin izin verdiği kadar alır; yalnız alınan kadar öder. */
  buyMaxProducer(id: string): number {
    const n = this.countMaxAffordable(id)
    if (n <= 0) return 0
    return this.buyProducer(id, n) ? n : 0
  }

  buyUpgrade(id: string): boolean {
    if (this.purchasedUpgrades.has(id)) return false
    const def = UPGRADE_BY_ID.get(id)
    if (!def) return false
    if (!this.upgradeTargetOwned(def)) return false
    // Açılış koşulları listeyle AYNI olmalı (eskiden yalnız arayüz listesi süzüyordu; doğrudan çağrı eşiği atlıyordu).
    if (def.requiresTotalEarned != null && this.totalEarned < def.requiresTotalEarned) return false
    if (def.requiresProducer != null && (this.producers[def.requiresProducer] ?? 0) <= 0) return false
    if (def.requiresUpgrade != null && !this.purchasedUpgrades.has(def.requiresUpgrade)) return false
    const cost = this.upgradeCostFor(def)
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'upgrade', id } })
    this.assetPaid[`g:${id}`] = cost
    this.purchasedUpgrades.add(id)
    this.upgradeDiscountActive = false
    this.upgradesBoughtSession++
    this.updateMissionProgress('buy_upgrade', 1)
    this.emit({ type: 'purchase' })
    this.emit({ type: 'money_changed' })
    this.checkAchievements()
    this.syncCampaignProgress()
    return true
  }

  upgradeCostFor(def: UpgradeDef): number {
    let cost = Math.floor(def.cost * ECONOMY_UPGRADE_COST_SCALE * (1 - upgradeCostDiscount(this.prestigeTree)))
    if (this.upgradeDiscountActive) cost = Math.floor(cost * 0.7)
    return cost
  }

  managerCostFor(def: ProducerDef): number {
    const owned = this.producers[def.id] ?? 0
    let cost = managerCost(def.baseIncome, owned)
    cost = Math.floor(cost * (1 - managerCostDiscount(this.prestigeTree)))
    if (this.prestigeShopPurchased.includes('manager_discount')) cost = Math.floor(cost * 0.85)
    return cost
  }

  buyResearch(nodeId: string): boolean {
    const node = RESEARCH_NODES.find((n) => n.id === nodeId)
    if (!node) return false
    const level = this.research[nodeId] ?? 0
    if (level >= node.maxLevel) return false
    const cost = this.researchCostWithWeekly(researchCost(node, level))
    if (node.currency === 'money') {
      if (!this.canAfford(cost)) return false
      this.debitMoney(cost, { source: 'expense', metadata: { kind: 'research', id: nodeId } })
    } else {
      if (this.prestigePoints < cost) return false
      this.prestigePoints -= cost
    }
    this.research[nodeId] = level + 1
    if (nodeId === 'credit_mgmt') this.bank.creditScore = Math.min(100, this.bank.creditScore + CREDIT_MGMT_SCORE_PER_LEVEL)
    this.emit({ type: 'research_purchased', nodeId, level: level + 1 })
    this.emit({ type: 'money_changed' })
    return true
  }

  /**
   * EMP-09: araştırma satırı için gerçek gelir kazancı ile maliyeti AYRI verir. gainPerDay: bir seviye eklenince
   * günlük gelir farkı (harcanan PP artık gelir çarpanını düşürmediğinden gizli maliyet yoktur). cost: sonraki
   * seviyenin fiyatı; currency: hangi bakiyeden ödendiği ('money' veya 'prestige').
   * Durum değişmez (geçici uygulanıp geri alınır).
   */
  researchEffectPreview(nodeId: string): {
    gainPerDay: number
    currency: 'money' | 'prestige'
    cost: number
    maxed: boolean
    affordable: boolean
  } | null {
    const node = RESEARCH_NODES.find((n) => n.id === nodeId)
    if (!node) return null
    const level = this.research[nodeId] ?? 0
    const cost = this.researchCostWithWeekly(researchCost(node, level))
    const maxed = level >= node.maxLevel
    const affordable = !maxed && (node.currency === 'money' ? this.canAfford(cost) : this.prestigePoints >= cost)
    if (maxed) return { gainPerDay: 0, currency: node.currency, cost, maxed, affordable }
    const before = this.incomePerDay()
    this.research[nodeId] = level + 1
    let after: number
    try {
      after = this.incomePerDay()
    } finally {
      this.research[nodeId] = level
    }
    return { gainPerDay: after - before, currency: node.currency, cost, maxed, affordable }
  }

  /**
   * EMP-11: `producer_mult` yükseltmesi yalnızca hedef firmaya (producerId) sahipken geçerlidir. Sahip değilken
   * satın alınırsa etkisiz kalır (₺29M harcanmış örnek), bu yüzden hem listede hem satın almada engellenir.
   */
  upgradeTargetOwned(def: UpgradeDef): boolean {
    if (def.effect !== 'producer_mult' || !def.producerId) return true
    return (this.producers[def.producerId] ?? 0) > 0
  }

  availableUpgrades(): UpgradeDef[] {
    return UPGRADES.filter((u) => {
      if (this.purchasedUpgrades.has(u.id)) return false
      if (u.requiresTotalEarned != null && this.totalEarned < u.requiresTotalEarned) return false
      if (u.requiresProducer != null && (this.producers[u.requiresProducer] ?? 0) <= 0) return false
      if (u.requiresUpgrade != null && !this.purchasedUpgrades.has(u.requiresUpgrade)) return false
      if (!this.upgradeTargetOwned(u)) return false
      return true
    })
  }

  /**
   * Yükseltme satın alınırsa günlük gelirde ne değişir (EMP-11 yardımcı). deltaPerDay: anlık gelir farkı.
   * blocked: 'bought' (zaten sahip), 'target_missing' (hedef firma yok → satın alınamaz), null.
   * Hesap geçici olarak uygulanıp geri alınır; oyun durumu değişmez.
   */
  upgradeEffectPreview(id: string): { deltaPerDay: number; hasEffect: boolean; blocked: 'bought' | 'target_missing' | null } {
    const def = UPGRADE_BY_ID.get(id)
    if (!def || this.purchasedUpgrades.has(id)) return { deltaPerDay: 0, hasEffect: false, blocked: 'bought' }
    if (!this.upgradeTargetOwned(def)) return { deltaPerDay: 0, hasEffect: false, blocked: 'target_missing' }
    let before = 0
    let after = 0
    this.baseline(() => {
      before = this.incomePerDay()
      this.purchasedUpgrades.add(id)
      try {
        after = this.incomePerDay()
      } finally {
        this.purchasedUpgrades.delete(id)
      }
    })
    const deltaPerDay = after - before
    return { deltaPerDay, hasEffect: Math.abs(deltaPerDay) > 1e-6, blocked: null }
  }

  buyPrestigeShopItem(itemId: string): boolean {
    const item = PRESTIGE_SHOP_ITEMS.find((i) => i.id === itemId)
    if (!item) return false
    if (!item.repeatable && this.prestigeShopPurchased.includes(itemId)) return false
    if (this.prestigePoints < item.cost) return false
    this.prestigePoints -= item.cost
    this.prestigeShopPurchased.push(itemId)
    this.emit({ type: 'money_changed' })
    return true
  }

  /**
   * Gelir çarpanı (PRES-01): toplam KAZANILAN prestij puanına bağlıdır, harcanabilir bakiyeye değil.
   * Dükkan/ağaç/araştırma harcaması bu değeri düşürmez.
   */
  prestigeIncomeMultiplier(): number {
    return prestigeMultiplier(this.lifetimePrestige)
  }

  /** Şu ana kadar harcanmış prestij puanı (sahip olunan dükkan, ağaç ve PP araştırma seviyelerinin toplam maliyeti). */
  prestigeSpentOnOwned(): number {
    let spent = 0
    for (const id of this.prestigeShopPurchased) {
      spent += PRESTIGE_SHOP_ITEMS.find((i) => i.id === id)?.cost ?? 0
    }
    for (const node of PRESTIGE_TREE_NODES) {
      if (this.prestigeTree[node.id] === true) spent += node.cost
    }
    for (const r of RESEARCH_NODES) {
      if (r.currency !== 'prestige') continue
      const level = this.research[r.id] ?? 0
      for (let k = 0; k < level; k++) spent += researchCost(r, k)
    }
    return spent
  }

  /**
   * PRES-01 eski kayıt geçişi: kazanılan puan = harcanabilir + harcanmış. Kayıtta lifetimePrestige yoksa veya
   * tutarsızsa en büyük değer alınır, böylece hiçbir kayıtta toplam azalmaz.
   */
  /**
   * EMP-11 eski kayıt geçişi (bir kez; yeni kayıtlar upgradeTargetMigrated taşır): hedef firması şu an olmayan
   * `producer_mult` yükseltmeleri, geçersiz kalmış satın almalardır. Ödenen tutar iade edilir ve yükseltme tekrar
   * alınabilir olur (firma sahibi olunca).
   */
  private migrateUnownedTargetUpgrades(): void {
    for (const id of [...this.purchasedUpgrades]) {
      const def = UPGRADE_BY_ID.get(id)
      if (!def || this.upgradeTargetOwned(def)) continue
      this.purchasedUpgrades.delete(id)
      const paid = this.assetPaid[`g:${id}`] ?? Math.floor(def.cost * ECONOMY_UPGRADE_COST_SCALE)
      this.addMigrationRefund('v4_mig_reason_no_target_upgrade', paid, 'money', 'no_target_upgrade')
      delete this.assetPaid[`g:${id}`]
    }
  }

  private migrateLifetimePrestige(): void {
    const derived = this.prestigePoints + this.prestigeSpentOnOwned()
    this.lifetimePrestige = Math.max(this.lifetimePrestige || 0, derived)
  }

  prestigeEligible(): boolean {
    return canPrestige(this.ipoValue(), this.ipoCount)
  }

  /** Sıradaki turun ödül puanı (beceri / dostluk / mentor / varis / seyahat çarpanları dahil). Tur hazır değilse 0. */
  pendingPrestigePoints(): number {
    return this.roundPoints(calcPrestigePoints(this.ipoValue(), this.ipoCount))
  }

  private roundPoints(base: number): number {
    return Math.floor(
      base
        * skillPrestigeMult(this.playerSkills)
        * friendshipPrestigeMult(this.friendships)
        * mentorPrestigeMult(this.mentorEnemy)
        * (1 + (this.activeHeirRole()?.ipoBonus ?? 0))
        * (1 + travelPrestigeBonus(this.travel, gameDay(this.gameTimeMs))),
    )
  }

  /** Kalıcı gelir çarpanı: prestij çarpanı × tur çarpanı (harcanan puan düşürmez). */
  private permanentIncomeFactor(lifetime: number, rounds: number): number {
    return prestigeMultiplier(lifetime) * this.ipoRoundsFactor(rounds)
  }

  /** Tur çarpanı: eski kayıttan gelen turlar ×1,15, yeni turlar ×perRoundIncome. Gösterilen = uygulanan. */
  private ipoRoundsFactor(rounds: number): number {
    const old = Math.min(Math.max(0, this.legacyIpoRounds), Math.max(0, rounds))
    return Math.pow(LEGACY_IPO_ROUND_INCOME, old) * Math.pow(IPO_LADDER.perRoundIncome, Math.max(0, rounds) - old)
  }

  /**
   * Halka arz durumu (salt okunur). Hiçbir şey sıfırlanmadığı için tavsiye/bekleme mantığı yoktur:
   * `ready` ise turu yapmak her zaman kazandırır.
   */
  ipoAdvice(): IpoAdvice {
    const p = this.ipoProgress()
    const round = this.ipoCount + 1
    const pointsToEarn = p.ready ? this.pendingPrestigePoints() : this.roundPoints(ipoRoundPoints(round))
    const multiplierNow = this.permanentIncomeFactor(this.lifetimePrestige, this.ipoCount)
    const multiplierAfter = this.permanentIncomeFactor(this.lifetimePrestige + pointsToEarn, this.ipoCount + 1)
    return {
      ready: p.ready,
      round,
      value: p.current,
      threshold: p.target,
      pct: p.pct,
      remaining: Math.max(0, p.target - p.current),
      pointsToEarn,
      multiplierNow,
      multiplierAfter,
      gainPct: Math.round((multiplierAfter / multiplierNow - 1) * 1000) / 10,
      unlocks: ipoRoundUnlocks(round),
    }
  }

  /**
   * Önizleme. `firstIpoBonus`: bu turun tetikleyeceği başarı nakdi için ALT SINIR (günlük gelire bağlı üst sınır tur
   * sonrası biraz artabilir; gerçek ödül bundan az değildir). Arayüz "en az" diye yazar.
   */
  ipoPreview(): IpoPreviewData {
    const pointsToEarn = this.pendingPrestigePoints()
    const newTotal = this.lifetimePrestige + pointsToEarn
    const firstIpoBonus = pointsToEarn <= 0
      ? 0
      : this.achievementPayoutIfEarned(0, { flags: { ipoCount: this.ipoCount + 1, lifetimePrestige: newTotal, prestigePoints: this.prestigePoints + pointsToEarn } })
    return {
      round: this.ipoCount + 1,
      firstIpoBonus,
      pointsToEarn,
      newTotal,
      newMultiplier: prestigeMultiplier(newTotal),
      unlocks: ipoRoundUnlocks(this.ipoCount + 1),
      businessesOwned: Object.values(this.producers).reduce((s, n) => s + (n > 0 ? 1 : 0), 0),
      upgradesOwned: this.purchasedUpgrades.size,
      managersOwned: Object.values(this.managers).filter(Boolean).length,
      keepsPrestigeTree: true,
      keepsResearch: true,
      // Eski (ölü) arayüz alanları: artık nakde çevirme / başlangıç sermayesi yok.
      portfolioValue: 0, depositValue: 0, bondValue: 0, loanDebt: 0, liquidationNet: 0, startingCash: 0,
    }
  }

  /**
   * Halka arz turunu yapar. HİÇBİR ŞEY sıfırlanmaz: para, firmalar, adetler, yöneticiler, yükseltmeler,
   * şehirler, hisse/banka aynen kalır. Ödül: prestij puanı + kalıcı tur çarpanı + tura bağlı içerik.
   * Dönen değer: kazanılan puan (hazır değilse 0).
   */
  doPrestige(): number {
    const points = this.pendingPrestigePoints()
    if (points <= 0) return 0
    const value = this.ipoValue()

    const legacyRep = legacyReputationBonus(this.dynasty)
    const hasFamilyBiz = legacyHasFamilyBusiness(this.dynasty)
    const legacyCash = legacyWealthBonus(this.dynasty)

    this.prestigePoints += points
    this.lifetimePrestige += points
    this.ipoCount++
    this.ipoHistory.push({ round: this.ipoCount, points, value, day: gameDay(this.gameTimeMs) })
    if (this.ipoHistory.length > IPO_HISTORY_MAX) this.ipoHistory.splice(0, this.ipoHistory.length - IPO_HISTORY_MAX)
    const ipoThemeId = themeForIpoCount(this.ipoCount)
    if (ipoThemeId) this.unlockTheme(ipoThemeId)
    this.announceIpoUnlocks(this.ipoCount)

    // Miras kalemleri her turda uygulanır (eskiden yalnız sıfırlama sonrası başlangıçta).
    const prevRep = this.reputation
    if (legacyRep > 0) this.reputation = Math.min(200, this.reputation + legacyRep)
    if (legacyCash > 0) this.creditMoney(legacyCash, { source: 'reward', countsAsEarned: false, metadata: { kind: 'ipo_legacy', ipo: this.ipoCount } })
    if (hasFamilyBiz) {
      const firstProducer = PRODUCERS.find((p) => p.tier === 1)
      if (firstProducer && this.producerUnitsLeft(firstProducer.id) > 0) this.producers[firstProducer.id] = (this.producers[firstProducer.id] ?? 0) + 1
    }
    this.recordLegacyMonuments()
    this.recordChronicle('ipo', '🚀', fmt('ipo2_chronicle_fmt', { n: String(this.ipoCount), pts: String(points) }))
    syncEmpireFromProducers(this.empire, this.producers)

    this.addSeasonXp(points * 50)
    this.emit({ type: 'prestige', points, round: this.ipoCount })
    this.emit({ type: 'money_changed' })
    if (this.reputation !== prevRep) {
      this.emit({ type: 'reputation_changed', reputation: this.reputation, delta: this.reputation - prevRep })
    }
    this.checkAchievements()
    this.syncCampaignProgress()
    // Hanedan pasif geliri: tur başına tepe günlük gelirin %1'i (tepe sıfırlanmaz; kalıcı ek gelir). Başarı ödemesi
    // (günlük gelire bağlı üst sınır) hesaplandıktan SONRA eklenir; böylece önizlemedeki başarı nakdi birebir tutar.
    const dynastyBoostRate = this.prestigeShopPurchased.includes('dynasty_income_boost') ? 0.015 : 0.01
    this.dynastyPassiveIncome += Math.floor(this.peakIncomePerDay * dynastyBoostRate)
    return points
  }

  private announceIpoUnlocks(count: number): void {
    const unlocks = ipoRoundUnlocks(count)
    const names = unlocks.map((u) => `${u.emoji} ${u.name}`).join(', ')
    this.addGazette(names
      ? fmt('ipo2_gz_round_unlocks_fmt', { n: String(count), names })
      : fmt('ipo2_gz_round_fmt', { n: String(count) }), 'player')
  }

  resolveBankruptcy(reason: string): void {
    const now = Date.now()
    if (now <= this.bank.bankruptcyCooldownUntil) return
    if (now - this.lastBankruptcyAt < BANKRUPTCY_COOLDOWN_MS) return

    const portfolio = portfolioValue(this.stock)
    const fireSale = liquidatePortfolio(this.stock, 0.62)
    const portfolioLoss = Math.max(0, portfolio - fireSale)
    const depositBefore = this.bank.deposit
    const bondsBefore = this.bank.bonds

    const { seized, updated } = seizeBusinesses(this.producers)
    this.producers = updated
    // Tamamen haczedilen firmada menajer/otomatik alım boşta kalmaz: görev ilişkisi anıya yazılır, firma geri
    // alınınca aynen döner (eskiden 0 birimlik firmada "çalışıyor" görünen menajer kalıyordu).
    for (const item of seized) {
      if ((this.producers[item.id] ?? 0) > 0) continue
      const mid = this.firmManagerAssignments[item.id]
      if (mid) { item.assignedManager = mid; delete this.firmManagerAssignments[item.id] }
      if (hasManager(this.managers, item.id)) { item.genericManager = true; this.managers[item.id] = false }
      if (this.managerAutoBuy[item.id]) { item.autoBuy = true; this.managerAutoBuy[item.id] = false }
    }
    syncEmpireFromProducers(this.empire, this.producers)

    const businessLoss = seized.reduce((sum, item) => sum + item.value, 0)
    const depositLoss = Math.floor(depositBefore * 0.3)
    const bondLoss = Math.floor(bondsBefore * 0.25)
    // Gerçek varlık kaybı. Kredi "cezası" buraya SAYILMAZ: iflas borcun %45'ini siler (kayıp değil, rahatlama);
    // eskiden kayıp ve kurtarma havuzu bu uydurma tutarla şişiyordu.
    const loss = portfolioLoss + depositLoss + bondLoss + businessLoss
    const loanBefore = this.bank.loan
    const creditBefore = this.bank.creditScore

    // İflas tasfiyesi: gerçek kazanç DEĞİL (ana para likidasyonu). totalEarned'i
    // artırmaz; yalnız nakit + işlem kaydı.
    if (fireSale > 0) this.creditMoney(fireSale, { source: 'bankruptcy_liquidation', countsAsEarned: false })
    this.bank.loan = Math.floor(this.bank.loan * (1 - bankruptcyWriteOffRate(this.bankruptcyCount)))
    this.bank.deposit = Math.floor(this.bank.deposit * 0.7)
    this.bank.bonds = Math.floor(this.bank.bonds * 0.75)
    this.bank.creditScore = Math.max(35, this.bank.creditScore - 18)
    this.bank.bankruptcyCooldownUntil = now + bankruptcyCooldownMs(this.bankruptcyCount)
    this.lastBankruptcyAt = now
    this.bankruptcyCount++
    this.bankruptcyCashGraceSince = 0
    this.bankruptcyRecoveryPool = Math.max(0, Math.floor(loss * 0.85))
    this.bankruptcyRecoveryClaimed = false
    this.bankruptcySeizedSnapshot = seized.map((item) => ({ ...item }))
    this.bankruptcyReport = {
      reason, loss, businessLoss, depositLoss, bondLoss,
      portfolioSold: fireSale, portfolioLoss,
      loanBefore, loanAfter: this.bank.loan, creditBefore, creditAfter: this.bank.creditScore,
    }
    this.stock.marketFear = Math.min(95, this.stock.marketFear + 20)
    this.stock.macroHeadline = `⚠️ İflas: ${reason}`

    this.emit({
      type: 'bankruptcy',
      loss,
      reason,
      recoveryPool: this.bankruptcyRecoveryPool,
      seizedBusinesses: seized.map((item) => item.id),
    })
    this.emit({
      type: 'story_beat',
      beatId: 'bankruptcy',
      text: `İflas ettin. ${formatMoney(loss)} değerinde varlık kaybı. Reklam izleyerek bir kısmını geri alabilirsin.`,
    })
    this.emit({ type: 'money_changed' })
  }

  hasPendingBankruptcyRecovery(): boolean {
    return this.bankruptcyRecoveryPool > 0 && !this.bankruptcyRecoveryClaimed
  }

  bankruptcyRecoveryPreview(multiplier = 1): number {
    return Math.floor(this.bankruptcyRecoveryPool * BANKRUPTCY_RECOVERY_BASE_RATE * multiplier)
  }

  /** Geri alınacak işletme birimleri (kartta söylenen = gerçekten dönen). */
  bankruptcyRecoveryUnitsPreview(multiplier = 1): { id: string; units: number }[] {
    const f = bankruptcyRestoreFraction(multiplier)
    return this.bankruptcySeizedSnapshot.map((it) => ({ id: it.id, units: restoredUnitsOf(it, f) }))
  }

  claimBankruptcyRecovery(multiplier = 1): number {
    if (!this.hasPendingBankruptcyRecovery()) return 0
    const cash = this.bankruptcyRecoveryPreview(multiplier)
    // ENG3-06: başarı nakdi kredi sırasında da ödenebilir; ölçüm kredinin öncesinde alınır.
    this.creditMoney(cash, { source: 'bankruptcy_liquidation', countsAsEarned: true, metadata: { kind: 'bankruptcy_recovery' } })
    if (this.bankruptcySeizedSnapshot.length > 0) {
      const snap = this.bankruptcySeizedSnapshot
      const hadNone = new Set(snap.filter((it) => (this.producers[it.id] ?? 0) <= 0).map((it) => it.id))
      this.producers = restoreSeizedBusinesses(this.producers, snap, bankruptcyRestoreFraction(multiplier))
      // Tamamen haczedilmiş firma geri gelince menajeri (hâlâ işe alınmış ve boşta ise) ve ayarları aynen döner.
      for (const it of snap) {
        if (!hadNone.has(it.id)) continue
        const mid = it.assignedManager as NamedManagerId | undefined
        if (mid && !this.firmManagerAssignments[it.id] && this.isNamedManagerHired(mid) && !this.namedManagerAssignedFirm(mid)) {
          this.firmManagerAssignments[it.id] = mid
        }
        if (it.genericManager) this.managers[it.id] = true
        if (it.autoBuy && this.canAutoBuyFirm(it.id)) this.managerAutoBuy[it.id] = true
      }
      syncEmpireFromProducers(this.empire, this.producers)
    }
    this.bankruptcyRecoveryClaimed = true
    this.bankruptcyRecoveryPool = 0
    this.bankruptcySeizedSnapshot = []
    this.bankruptcyReport = null
    // ENG3-06: talebin açtığı başarılar aynı anda ödenir. Dönüş YALNIZ kurtarma nakdidir: başarı payını çağıran
    // (measureClaim) ayrıca ölçer; ikisini toplamak toast'ta başarı ödülünü iki kez sayıyordu (+₺88K yazıp ₺85K verilirdi).
    this.checkAchievements()
    this.emit({ type: 'money_changed' })
    return cash
  }

  discardBankruptcyRecovery(): void {
    this.bankruptcyRecoveryPool = 0
    this.bankruptcyRecoveryClaimed = true
    this.bankruptcySeizedSnapshot = []
    this.bankruptcyReport = null
  }

  bankDeposit(amount: number): boolean {
    const n = Math.floor(amount)
    if (n <= 0 || n > this.money) return false
    this.bank.deposit += n
    this.debitMoney(n, { source: 'bank_deposit' })
    return true
  }

  bankWithdraw(amount: number): boolean {
    const n = Math.floor(amount)
    if (n <= 0 || n > this.bank.deposit) return false
    this.bank.deposit -= n
    this.creditMoney(n, { source: 'bank_withdraw', countsAsEarned: false }) // transfer — kazanç DEĞİL
    return true
  }

  bankTakeLoan(amount: number): boolean {
    const n = Math.floor(amount)
    if (n <= 0) return false
    if (reputationLoanBlocked(this.reputation) && !torpilBypassCreditScore(this.torpil)) {
      this.addGazette(headlineLoanDenied(this.playerName), 'market')
      this.emit({ type: 'loan_denied', reason: 'Banka kredi başvurunu reddetti — itibarın çok düşük' })
      return false
    }
    const nw = this.financeNetWorth()
    const cap = maxLoan(this.totalEarned, nw, this.bank.creditScore)
    if (this.bank.loan + n > cap) return false
    if (this.bank.loan <= 0) this.bank.loanTakenDay = gameDay(this.gameTimeMs)
    this.bank.loan += n
    if (torpilBypassCreditScore(this.torpil) && reputationLoanBlocked(this.reputation)) {
      this.addReputation(reputationFromScandal())
    }
    this.creditMoney(n, { source: 'loan_received', countsAsEarned: false }) // borç — kazanç DEĞİL
    return true
  }

  bankRepayLoan(amount: number): boolean {
    const n = Math.floor(amount)
    if (n <= 0) return false
    const pay = Math.min(n, this.bank.loan, this.money)
    if (pay <= 0) return false
    this.bank.loan -= pay
    if (this.bank.loan === 0) {
      // TAPS2-16: kredi puanı ödülü yalnız kredi gerçekten kullanıldıysa (≥ 5 oyun günü) verilir;
      // al-hemen-öde döngüsüyle puan çiftçiliği yapılamaz.
      const held = gameDay(this.gameTimeMs) - (this.bank.loanTakenDay ?? 0)
      if (held >= 5) this.bank.creditScore = Math.min(100, this.bank.creditScore + 3)
      this.bank.loanTakenDay = undefined
    }
    this.debitMoney(pay, { source: 'loan_repaid' })
    return true
  }

  bankBuyBonds(amount: number): boolean {
    const n = Math.floor(amount)
    if (n <= 0 || n > this.money) return false
    this.bank.bonds += n
    this.debitMoney(n, { source: 'bond_buy' })
    return true
  }

  bankSellBonds(amount: number): boolean {
    const n = Math.floor(amount)
    if (n <= 0 || n > this.bank.bonds) return false
    this.bank.bonds -= n
    this.creditMoney(n, { source: 'bond_sell', countsAsEarned: false }) // ana para — kazanç DEĞİL
    return true
  }

  /** Yalnız likit kısım: nakit + hisse + tahvil + mevduat + emtia − borç. */
  liquidNetWorth(): number {
    let commodities = 0
    for (const c of COMMODITIES) commodities += (this.commodities.holdings[c.id] ?? 0) * (this.commodities.prices[c.id] ?? 0)
    return netWorth(this.money, portfolioValue(this.stock), this.bank) + commodities
  }

  /**
   * Varlık alımını kaydet (ENG2-04): ödenen gerçek bedel tutulur; adet satılırsa orantılı küçülür.
   * Kayıtsız (serbest verilen / eski kayıttan gelen) adetler bugünkü yeniden-alış bedeliyle değerlenir.
   */
  private recordUnitPurchase(def: ProducerDef, ownedBefore: number, count: number, cost: number): void {
    const kp = `u:${def.id}`
    const kc = `un:${def.id}`
    const covered = Math.min(this.assetPaid[kc] ?? 0, ownedBefore)
    let paid = (this.assetPaid[kp] ?? 0) * (this.assetPaid[kc] ? covered / this.assetPaid[kc]! : 0)
    if (ownedBefore > covered) paid += this.applyProducerCostChain(producerCost(def, covered, ownedBefore - covered))
    this.assetPaid[kp] = paid + cost
    this.assetPaid[kc] = ownedBefore + count
  }

  private unitsValue(def: ProducerDef, owned: number): number {
    const covered = this.assetPaid[`un:${def.id}`] ?? 0
    if (covered <= 0) return this.applyProducerCostChain(producerCost(def, 0, owned))
    const eff = Math.min(covered, owned)
    let v = (this.assetPaid[`u:${def.id}`] ?? 0) * (eff / covered)
    if (owned > eff) v += this.applyProducerCostChain(producerCost(def, eff, owned - eff))
    return v
  }

  /**
   * Firmaların (adet + seviye + firma geliştirmeleri) ve genel yükseltmelerin DEĞERİ: ödenen gerçek bedel
   * (kayıt yoksa bugünkü yeniden-alış bedeli). Nakit eşit değerli varlığa çevrilince servet AZALMAZ.
   */
  empireAssetValue(): number {
    let total = 0
    for (const def of PRODUCERS) {
      const owned = this.producers[def.id] ?? 0
      if (owned <= 0) continue
      total += this.unitsValue(def, owned)
      const level = this.producerLevel(def.id)
      for (let l = 1; l < level; l++) {
        const c = this.assetPaid[`l:${def.id}:${l}`] ?? firmLevelUpCost(def, l, owned)
        if (Number.isFinite(c)) total += c
      }
      for (const upId of this.producerUpgrades[def.id] ?? []) {
        const c = this.assetPaid[`f:${def.id}:${upId}`] ?? this.firmUpgradeCostFor(def, upId)
        if (Number.isFinite(c)) total += c
      }
    }
    for (const id of this.purchasedUpgrades) {
      const u = UPGRADE_BY_ID.get(id)
      if (u) total += this.assetPaid[`g:${id}`] ?? Math.floor(u.cost * ECONOMY_UPGRADE_COST_SCALE * (1 - upgradeCostDiscount(this.prestigeTree)))
    }
    for (const [tierKey, lv] of Object.entries(this.tierEfficiency)) {
      for (let l = 0; l < Number(lv); l++) total += this.assetPaid[`t:${tierKey}:${l}`] ?? 0
    }
    return total
  }

  /**
   * H2-02 — Net servetin KALEMLERİ; toplamları `empireNetWorth()` ile birebir eşittir (kalem toplamı = başlık).
   * UI satırları buradan yazar: Nakit / Mevduat / Tahvil / Hisse / Emtia / Firmalar (alış bedeli) / −Borç.
   */
  netWorthBreakdown(): { cash: number; deposit: number; bonds: number; stocks: number; commodities: number; firms: number; debt: number; total: number } {
    let commodities = 0
    for (const c of COMMODITIES) commodities += (this.commodities.holdings[c.id] ?? 0) * (this.commodities.prices[c.id] ?? 0)
    const cash = this.money, deposit = this.bank.deposit, bonds = this.bank.bonds
    const stocks = portfolioValue(this.stock), firms = this.empireAssetValue(), debt = this.bank.loan
    return { cash, deposit, bonds, stocks, commodities, firms, debt, total: cash + deposit + bonds + stocks + commodities + firms - debt }
  }

  /**
   * H3-11 — "Kaç günde yeter?" TEK hesap: eksik tutar / başlıktaki günlük NET gelir (`dailySettlementBreakdown().total`).
   * Firmalar, Yaşam ve başlık aynı sayıyı kullanır. Gelir ≤ 0 ise null.
   */
  daysToAfford(cost: number): number | null {
    const missing = Math.max(0, cost - this.money)
    if (missing <= 0) return 0
    const net = this.dailySettlementBreakdown().total
    if (!(net > 0)) return null
    return Math.max(1, Math.ceil(missing / net))
  }

  /**
   * H1-13 — Patron moduna geçişin gelir etkisi: kariyer maaşı + işe bağlı bonuslar biter, gelir yalnız firmalardan
   * gelir. `delta` < 0 ise geçiş kazancı düşürür (UI uyarır/engeller).
   */
  bossModeIncomeChange(): { before: number; after: number; delta: number; wage: number } {
    const bd = this.dailySettlementBreakdown()
    const wage = bd.careerWage
    return { before: bd.total, after: bd.total - wage, delta: -wage, wage }
  }

  /** TEK servet tanımı ("Net servet"): likit + firma/yükseltme değeri − borç. */
  empireNetWorth(): number {
    return this.liquidNetWorth() + this.empireAssetValue()
  }

  /** Geriye dönük ad: artık empireNetWorth ile AYNI sayı (tüm tüketiciler tek tanım kullanır). */
  financeNetWorth(): number {
    return this.empireNetWorth()
  }

  maxAvailableLoan(): number {
    if (reputationLoanBlocked(this.reputation) && !torpilBypassCreditScore(this.torpil)) return 0
    const cap = maxLoan(this.totalEarned, this.financeNetWorth(), this.bank.creditScore)
    return Math.max(0, cap - this.bank.loan)
  }

  addSeasonXp(amount: number): void {
    if (amount <= 0) return
    this.ensureSeason()
    const mult = 1 + seasonXpBonus(this.prestigeTree) + (this.season.adXpDoubled ? 1 : 0)
    this.season.xp += Math.floor(amount * mult)
    this.updateMissionProgress('season_xp', Math.floor(amount * mult))
    this.emit({ type: 'season_updated', xp: this.season.xp, tier: currentTier(this.season.xp) })
  }

  claimSeasonTier(tier: number, track: SeasonTrack = 'free'): boolean {
    this.ensureSeason()
    if (tier < 1 || tier > currentTier(this.season.xp)) return false
    if (track === 'premium') {
      if (!this.season.premiumUnlocked) return false
      if (this.season.claimedPremiumTiers.includes(tier)) return false
    } else if (this.season.claimedTiers.includes(tier)) {
      return false
    }
    const reward = rewardForTier(tier, track)
    if (track === 'premium') {
      this.season.claimedPremiumTiers.push(tier)
    } else {
      this.season.claimedTiers.push(tier)
    }
    if (reward.type === 'money') {
      this.creditMoney(reward.value, { source: 'reward', countsAsEarned: true, metadata: { kind: 'season', tier } })
    } else if (reward.type === 'boost') {
      this.grantPendingBoost('income_2x', reward.value * 60_000, 'Sezon bonusu', '🎖️', 'boost_label_season')
    } else if (reward.type === 'theme') {
      const themeId = themeForTier(tier)
      if (themeId) this.unlockTheme(themeId)
    } else if (reward.type === 'chest_ticket') {
      this.chestTickets += reward.value
    }
    // ENG2-08: sezon kademesine bağlı tema, ödül türü ne olursa olsun (15. kademe: sandık bileti + 'night' teması) verilir.
    const tierTheme = themeForTier(tier)
    if (tierTheme) this.unlockTheme(tierTheme)
    if (tier >= 10) this.awardBadge('season_10')
    if (tier >= 20) this.awardBadge('season_20')
    if (tier >= 30) this.awardBadge('season_30')
    this.updateMissionProgress('season_tier', 1)
    this.emit({ type: 'season_claimed', tier, reward: reward.label, track })
    this.checkAchievements()
    return true
  }

  unlockSeasonPremium(): void {
    this.ensureSeason()
    if (this.season.premiumUnlocked) return
    this.season.premiumUnlocked = true
    this.triggerStoryBeat('premium_season')
    this.emit({ type: 'premium_season_unlocked' })
  }

  grantChestTickets(count: number): void {
    this.chestTickets = Math.max(0, this.chestTickets + count)
  }

  private applyChestLootResult(loot: ChestLootResult): number {
    if (loot.money > 0) this.creditMoney(loot.money, { source: 'reward', countsAsEarned: true, metadata: { kind: 'chest' } })
    if (loot.boostMinutes > 0) {
      this.grantPendingBoost('income_2x', loot.boostMinutes * 60_000, `${loot.label} sandık`, loot.emoji, 'boost_label_chest', `chest_rarity_${loot.rarity}`)
    }
    if (loot.seasonXp > 0) this.addSeasonXp(loot.seasonXp)
    if (loot.chestTickets > 0) this.chestTickets += loot.chestTickets
    this.chestPityCounter = shouldResetPity(loot.rarity) ? 0 : this.chestPityCounter + 1
    if (loot.rarity === 'legendary') this.triggerStoryBeat('chest_legendary')
    this.emit({ type: 'chest_opened', loot, amount: loot.money })
    return loot.money
  }

  openPaidChest(): ChestLootResult | null {
    if (this.chestTickets <= 0) return null
    this.chestTickets--
    const loot = rollChestLoot(this.incomePerDay(), this.chestPityCounter, true)
    this.applyChestLootResult(loot)
    return loot
  }

  hasClaimableSeasonReward(): boolean {
    this.ensureSeason()
    return hasClaimableSeasonReward(this.season)
  }

  syncCampaignProgress(): void {
    const step = currentCampaignStep(this.campaign)
    if (!step) return
    const chapter = chapterById(this.campaign.chapterId)
    if (!chapter || !isChapterUnlocked(chapter, this.lifetimeTotalEarned, this.campaign.completedChapters)) return
    this.campaign.stepProgress = Math.max(this.campaign.stepProgress, campaignStepSnapshot(this, step))
  }

  claimCampaignStep(): { money: number; boostMinutes: number } | null {
    this.syncCampaignProgress()
    if (!hasClaimableCampaignStep(this, this.campaign)) return null
    const step = currentCampaignStep(this.campaign)!
    const chapter = chapterById(this.campaign.chapterId)!
    if (step.rewardMoney > 0) this.creditMoney(step.rewardMoney, { source: 'reward', countsAsEarned: true, metadata: { kind: 'campaign' } })
    if (step.rewardBoostMinutes > 0) {
      this.grantPendingBoost('income_2x', step.rewardBoostMinutes * 60_000, 'Kampanya ödülü', '📜', 'boost_label_campaign')
    }
    if (step.storyBeatId) this.triggerStoryBeat(step.storyBeatId)
    this.emit({ type: 'campaign_step', chapterId: chapter.id, stepId: step.id, reward: step.title })

    this.campaign.stepIndex++
    this.campaign.stepProgress = 0
    if (this.campaign.stepIndex >= chapter.steps.length) {
      if (!this.campaign.completedChapters.includes(chapter.id)) {
        this.campaign.completedChapters.push(chapter.id)
      }
      const next = chapterById(chapter.id + 1)
      if (next && isChapterUnlocked(next, this.lifetimeTotalEarned, this.campaign.completedChapters)) {
        this.campaign.chapterId = next.id
        this.campaign.stepIndex = 0
      }
    }
    return { money: step.rewardMoney, boostMinutes: step.rewardBoostMinutes }
  }

  hasClaimableCampaignReward(): boolean {
    this.syncCampaignProgress()
    return hasClaimableCampaignStep(this, this.campaign)
  }

  doubleSeasonXpWithAd(): void {
    this.season.adXpDoubled = true
  }

  buyPrestigeTreeNode(nodeId: string): boolean {
    const node = PRESTIGE_TREE_NODES.find((n) => n.id === nodeId)
    if (!node || !canBuyNode(this.prestigeTree, node, this.prestigePoints)) return false
    this.prestigePoints -= node.cost
    this.prestigeTree[nodeId] = true
    this.emit({ type: 'prestige_tree', nodeId })
    this.emit({ type: 'money_changed' })
    this.checkAchievements()
    return true
  }

  /** Otomatik alım bu firmada açılabilir mi? Eski genel yönetici VEYA firmaya atanmış isimli menajer (ENG2-02). */
  canAutoBuyFirm(producerId: string): boolean {
    return hasManager(this.managers, producerId) || this.firmManagerAssignments[producerId] !== undefined
  }

  toggleManagerAutoBuy(producerId: string): void {
    if (!this.canAutoBuyFirm(producerId)) return
    this.managerAutoBuy[producerId] = !this.managerAutoBuy[producerId]
    if (this.managerAutoBuy[producerId]) {
      this.updateMissionProgress('autobuy_enable', 1)
    }
  }

  managerAutoBuyCount(): number {
    return Object.entries(this.managerAutoBuy).filter(([id, on]) => on && this.canAutoBuyFirm(id)).length
  }

  setActiveStockTicker(id: string): void {
    if (this.stock.tickers[id]) this.stock.activeTickerId = id
  }

  dailyGoalTarget(): number {
    this.ensureDailyGoal()
    if (this.dailyGoalTargetSnapshot <= 0) this.refreshDailyGoalSnapshots()
    return this.dailyGoalTargetSnapshot
  }

  dailyGoalRewardPreview(): number {
    this.ensureDailyGoal()
    if (this.dailyGoalRewardSnapshot <= 0) this.refreshDailyGoalSnapshots()
    return this.dailyGoalRewardSnapshot
  }

  weeklyRewardPreview(): number {
    this.ensureWeekly()
    return this.weekly.rewardCash ?? weeklyRewardCash(this.incomePerDay())
  }

  hasCodexLegalComplete(): boolean {
    return PRODUCERS.filter((p) => !p.illegal && !p.category).every((p) => (this.producers[p.id] ?? 0) >= 1)
  }

  hasCodexAllComplete(): boolean {
    return PRODUCERS.every((p) => (this.producers[p.id] ?? 0) >= 1)
  }

  codexCompletionBonus(): { legal: boolean; all: boolean } {
    return { legal: this.hasCodexLegalComplete(), all: this.hasCodexAllComplete() }
  }

  unlockTheme(themeId: ThemeId): void {
    if (!this.unlockedThemes.has(themeId)) {
      this.unlockedThemes.add(themeId)
      this.emit({ type: 'theme_unlocked', themeId })
      this.awardBadge(`theme_${themeId}`)
      if (themeId !== 'default') this.triggerStoryBeat(`theme_${themeId}`)
    }
  }

  setActiveTheme(themeId: ThemeId): void {
    if (!this.unlockedThemes.has(themeId)) return
    this.activeTheme = themeId
  }

  triggerStoryBeat(beatId: string): void {
    if (this.seenStoryBeats.has(beatId)) return
    this.seenStoryBeats.add(beatId)
    const beat = storyBeat(beatId)
    if (beat) this.emit({ type: 'story_beat', beatId, text: beat.text })
  }

  awardBadge(badgeId: string): void {
    if (this.earnedBadges.has(badgeId)) return
    this.earnedBadges.add(badgeId)
    this.emit({ type: 'badge_earned', badgeId })
  }

  undergroundCooldownRemaining(actionId: UndergroundActionId): number {
    const until = this.undergroundCooldowns[actionId] ?? 0
    return Math.max(0, until - Date.now())
  }

  /** Salt-okunur: yeraltı eyleminin nakit bedeli (useUndergroundAction aynı değeri tahsil eder). */
  undergroundActionCost(actionId: UndergroundActionId): number {
    if (actionId === 'lawyer') return this.incomePerDay() * 0.5
    if (actionId === 'bribe') return Math.floor(this.money * 0.05)
    return Math.max(1, this.illegalIncomePerDay() * 0.2)
  }

  canUseUnderground(actionId: UndergroundActionId): { ok: boolean; reason?: string } {
    if (this.undergroundCooldownRemaining(actionId) > 0) {
      return { ok: false, reason: 'Bekleme süresi' }
    }
    if (actionId === 'lawyer') {
      const cost = this.undergroundActionCost('lawyer')
      // TAPS2-13: korunacak yasa dışı iş yoksa avukat tutmanın anlamı yok.
      if (this.illegalIncomePerDay() <= 0 && this.illegalHeat <= 0) return { ok: false, reason: 'Yasa dışı iş yok' }
      if (!this.canAfford(cost)) return { ok: false, reason: 'Yetersiz para' }
    }
    if (actionId === 'bribe') {
      const cost = this.undergroundActionCost('bribe')
      if (this.illegalHeat <= 0) return { ok: false, reason: 'Isı yok' }
      if (cost <= 0 || !this.canAfford(cost)) return { ok: false, reason: 'Yetersiz para' }
    }
    if (actionId === 'launder') {
      const cost = this.undergroundActionCost('launder')
      if (this.illegalIncomePerDay() <= 0) return { ok: false, reason: 'Illegal gelir yok' }
      if (!this.canAfford(Math.max(1, cost))) return { ok: false, reason: 'Yetersiz para' }
    }
    return { ok: true }
  }

  useUndergroundAction(actionId: UndergroundActionId): boolean {
    const check = this.canUseUnderground(actionId)
    if (!check.ok) return false
    const cooldowns: Record<UndergroundActionId, number> = {
      lawyer: 10 * 60_000,
      bribe: 5 * 60_000,
      launder: 15 * 60_000,
    }

    if (actionId === 'lawyer') {
      this.debitMoney(this.undergroundActionCost('lawyer'), { source: 'expense', metadata: { kind: 'underground_lawyer' } })
      this.illegalHeat = Math.max(0, this.illegalHeat - 25)
      this.heatProtectionUntil = Date.now() + LAWYER_PROTECTION_MS
      this.undergroundLawyerUsed = true
      this.awardBadge('underground_lawyer')
    } else if (actionId === 'bribe') {
      this.debitMoney(this.undergroundActionCost('bribe'), { source: 'expense', metadata: { kind: 'underground_bribe' } })
      this.illegalHeat = Math.max(0, this.illegalHeat - 40)
    } else if (actionId === 'launder') {
      this.debitMoney(this.undergroundActionCost('launder'), { source: 'expense', metadata: { kind: 'underground_launder' } })
      this.launderingUntil = Date.now() + LAUNDER_DURATION_MS
    }

    this.undergroundCooldowns[actionId] = Date.now() + cooldowns[actionId]
    this.updateMissionProgress('use_underground', 1)
    this.emit({ type: 'underground_action', actionId })
    this.emit({ type: 'illegal_heat', heat: this.illegalHeat })
    this.emit({ type: 'money_changed' })
    this.checkAchievements()
    return true
  }

  upgradeFootballStadium(clubId: string): boolean {
    const club = this.empire.football.find((c) => c.clubId === clubId)
    if (!club) return false
    const cost = stadiumUpgradeCost(club.stadiumLevel)
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'football_stadium', club: clubId } })
    club.stadiumLevel++
    this.emit({ type: 'money_changed' })
    return true
  }

  upgradeFootballLeague(clubId: string): boolean {
    const club = this.empire.football.find((c) => c.clubId === clubId)
    if (!club || club.leagueLevel >= 4 || !canUpgradeLeague(club)) return false
    const cost = leagueUpgradeCost(club.leagueLevel)
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'football_league', club: clubId } })
    club.leagueLevel++
    this.emit({ type: 'money_changed' })
    if (club.leagueLevel === 3) this.triggerStoryBeat('football_superlig')
    if (club.leagueLevel === 4) this.triggerStoryBeat('football_europe')
    return true
  }

  empireLobby(): boolean {
    const cost = lobbyCost(this.empire.politics.influence)
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'empire_lobby' } })
    donateCampaign(cost, this.empire.politics)
    this.emit({ type: 'money_changed' })
    return true
  }

  empireDonate(amount: number): boolean {
    if (amount <= 0 || !this.canAfford(amount)) return false
    this.debitMoney(amount, { source: 'expense', metadata: { kind: 'empire_donate' } })
    donateCampaign(amount, this.empire.politics)
    this.emit({ type: 'money_changed' })
    return true
  }

  empireBoostDarkProduction(): boolean {
    const cost = Math.max(5000, this.incomePerDay() * 0.25)
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'empire_dark_boost' } })
    boostDarkProduction(this.empire.darkIndustry, this.gameTimeMs)
    this.emit({ type: 'money_changed' })
    return true
  }

  empireReduceDarkHeat(): boolean {
    const cost = Math.max(3000, this.incomePerDay() * 0.15)
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'empire_dark_heat' } })
    reduceDarkHeat(this.empire.darkIndustry)
    this.illegalHeat = Math.max(0, this.illegalHeat - 15)
    this.emit({ type: 'illegal_heat', heat: this.illegalHeat })
    this.emit({ type: 'money_changed' })
    return true
  }

  /**
   * Salt-okunur (ENG2-07): ısı kalkanı durumu. Bedel günlük gelire bağlıdır (en az ₺2.000); kalkan bitince
   * bile 30 dk bekleme vardır. Reklamla etkinleştirmede (viaAd) para alınmaz, bekleme yine geçerlidir.
   */
  heatShieldStatus(): { active: boolean; remainingMs: number; cooldownMs: number; cost: number; canActivate: boolean; reason: 'active' | 'cooldown' | 'no_illegal' | 'insufficient' | null } {
    const now = Date.now()
    const cost = Math.max(HEAT_SHIELD_MIN_COST, Math.floor(this.incomePerDay() * 0.3))
    const active = now < this.heatShieldUntil
    const cooldownMs = Math.max(0, (this.undergroundCooldowns['heat_shield'] ?? 0) - now)
    let reason: 'active' | 'cooldown' | 'no_illegal' | 'insufficient' | null = null
    if (active) reason = 'active'
    else if (cooldownMs > 0) reason = 'cooldown'
    else if (this.illegalIncomePerDay() <= 0 && this.illegalHeat <= 0) reason = 'no_illegal'
    else if (!this.canAfford(cost)) reason = 'insufficient'
    return { active, remainingMs: active ? this.heatShieldUntil - now : 0, cooldownMs, cost, canActivate: reason === null, reason }
  }

  activateHeatShield(viaAd = false): boolean {
    const st = this.heatShieldStatus()
    if (!st.canActivate) return false
    if (!viaAd) this.debitMoney(st.cost, { source: 'expense', metadata: { kind: 'heat_shield' } })
    const now = Date.now()
    this.heatShieldUntil = now + HEAT_SHIELD_DURATION_MS
    this.undergroundCooldowns['heat_shield'] = now + HEAT_SHIELD_COOLDOWN_MS
    this.emit({ type: 'illegal_heat', heat: this.illegalHeat })
    this.emit({ type: 'money_changed' })
    return true
  }

  isHeatShieldActive(): boolean {
    return Date.now() < this.heatShieldUntil
  }

  isSurpriseInvestorActive(): boolean {
    return false
  }

  addPendingBoost(item: PendingBoostItem): void {
    this.pendingBoosts.push(item)
    this.emit({ type: 'pending_boost_added', label: item.label })
  }

  grantPendingBoost(
    kind: PendingBoostItem['kind'],
    durationMs: number,
    label: string,
    emoji: string,
    labelKey?: string,
    labelArg?: string,
  ): void {
    this.addPendingBoost(createPendingBoost(kind, durationMs, label, emoji, labelKey, labelArg))
  }

  activatePendingBoost(id: string): boolean {
    const idx = this.pendingBoosts.findIndex((b) => b.id === id)
    if (idx < 0) return false
    const item = this.pendingBoosts[idx]!
    this.pendingBoosts.splice(idx, 1)
    const now = Date.now()
    switch (item.kind) {
      case 'income_2x':
        this.adBoostLabel = item.label
        this.adBoostEmoji = item.emoji
        this.adIncomeBoostUntil = Math.max(this.adIncomeBoostUntil, now) + item.durationMs
        this.emit({ type: 'ad_boost', until: this.adIncomeBoostUntil })
        break
      case 'income_3x':
        this.eventBoostLabel = item.label
        this.eventBoostEmoji = item.emoji
        this.eventBoostUntil = Math.max(this.eventBoostUntil, now) + item.durationMs
        this.emit({ type: 'ad_boost', until: this.eventBoostUntil })
        break
      case 'shop_1_5x':
        this.shopBoostLabel = item.label
        this.shopBoostEmoji = item.emoji
        this.shopBoostUntil = Math.max(this.shopBoostUntil, now) + item.durationMs
        this.emit({ type: 'ad_boost', until: this.shopBoostUntil })
        break
    }
    this.emit({ type: 'boost_activated', label: item.label })
    return true
  }

  hasPendingBoosts(): boolean {
    return this.pendingBoosts.length > 0
  }

  private tickNearMiss(now: number): void {
    if (now - this.lastNearMissToastAt < NEAR_MISS_COOLDOWN_MS) return

    const ipo = this.ipoProgress()
    if (ipo.pct >= 90 && ipo.pct < 100 && !this.nudgeFlags.has('ipo')) {
      this.nudgeFlags.add('ipo')
      this.lastNearMissToastAt = now
      this.emit({ type: 'near_miss', kind: 'ipo', message: 'Birleşmeye az kaldı!' })
      return
    }
    this.ensureSeason()
    const prog = tierProgress(this.season.xp)
    if (prog.pct >= 95 && prog.pct < 100 && !this.nudgeFlags.has('season')) {
      this.nudgeFlags.add('season')
      this.lastNearMissToastAt = now
      this.emit({ type: 'near_miss', kind: 'season', message: 'Sezon tier\'ına az kaldı!' })
      return
    }
  }

  peekDailyStreakReset(): boolean {
    if (!this.dailyLastClaim) return false
    const yesterday = yesterdayKey()
    return this.dailyLastClaim !== yesterday && this.dailyLastClaim !== todayKey()
  }

  /**
   * Geri dönüş bonusu (ENG2-08): ≥ 24 saat yokluktan sonra, yokluğun her günü için 3 oyun günü gelir
   * (en çok 7 gün → 21 oyun günü ≈ 4 dk oyun). Bekleyen tutar kayıtta kalır; talep edilene dek durur.
   * Nakit olarak verilir, totalEarned/IPO ilerlemesine yazılmaz (offline ödülüyle aynı kural).
   */
  claimComebackBonus(multiplier = 1): number {
    if (!this.hasPendingComeback()) return 0
    const safe = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1
    const amount = Math.floor(this.comebackPending * safe)
    const settlementAt = this.comebackSettlementAt
    this.discardComeback()
    if (amount <= 0) return 0
    this.addMoneyRaw(amount)
    this.recordMoneyTx(amount, 'credit', 'reward', false, { kind: 'comeback', settlementAt: settlementAt ?? 0 })
    this.comebackClaimed = true
    this.emit({ type: 'money_changed' })
    this.checkAchievements()
    return amount
  }

  /** Geri dönüş bonusu — reklam sonrası katlı talep. */
  claimComebackViaAd(multiplier = 1): number {
    return this.claimComebackBonus(multiplier)
  }

  hasPendingComeback(): boolean {
    return Number.isFinite(this.comebackPending)
      && this.comebackPending > 0
      && this.validRewardSettlementIdentity(this.comebackSettlementAt) !== null
  }

  private validRewardSettlementIdentity(value: unknown): number | null {
    return Number.isFinite(value) && Number(value) > 0 ? Number(value) : null
  }

  /** v4: bekleyen geri dönüş bonusu talep edilene dek sunulur (sunum işareti yalnız bilgi amaçlı). */
  shouldPresentComeback(): boolean {
    return this.hasPendingComeback()
  }

  markComebackPresented(): boolean {
    if (!this.shouldPresentComeback()) return false
    this.comebackPresentedSettlementAt = this.comebackSettlementAt
    return true
  }

  hasPendingOfflineReward(): boolean {
    return Number.isFinite(this.pendingOfflineEarnings)
      && this.pendingOfflineEarnings > 0
      && this.validRewardSettlementIdentity(this.offlineRewardSettlementAt) !== null
  }

  /** v4: bekleyen çevrimdışı kazanç talep edilene dek sunulur (sunum işareti kaybı yüklemede önlenir). */
  shouldPresentOfflineReward(): boolean {
    return this.hasPendingOfflineReward()
  }

  markOfflineRewardPresented(): boolean {
    if (!this.shouldPresentOfflineReward()) return false
    this.offlineRewardPresentedSettlementAt = this.offlineRewardSettlementAt
    return true
  }

  /** Offline kazanc? hesapla ? otomatik verilmez */
  applyOfflineEarnings(lastSaveTime: number): number {
    const now = Date.now()
    // ENG3-02: bir yokluk penceresi yalnız bir kez sayılır. Aynı kayıt tekrar değerlendirilirse
    // (ör. açılış yeniden denenirse) pencere ÜSTÜNE eklenip ödül her seferinde katlanıyordu
    // (2.96B → 5.9B → 8.9B). Sayım, son kapatılan noktadan (offlineSettledUntil) başlar.
    const from = Number.isFinite(lastSaveTime) ? Math.max(lastSaveTime, this.offlineSettledUntil) : lastSaveTime
    const awayMs = now - from
    this.lastActiveAt = now

    // v4: talep edilmemiş kazanç korunur; yeni bir yokluk varsa ÜSTÜNE eklenir (eskiden erken dönüp
    // hem eski ödülü hem sonraki yokluğu kaybettiriyordu).
    const carriedOffline = this.hasPendingOfflineReward() ? this.pendingOfflineEarnings : 0
    if (carriedOffline <= 0) {
      this.pendingOfflineEarnings = 0
      this.offlineRewardSettlementAt = null
      this.offlineRewardPresentedSettlementAt = null
    }

    if (!Number.isFinite(lastSaveTime) || awayMs <= 0) return this.pendingOfflineEarnings

    // ENG-04: 12 sn'lik (1 oyun günü) yokluk her yeniden yüklemede ödül penceresi açıyordu;
    // asgari 2 dakika (10 oyun günü) yokluk gerekir.
    const elapsed = Math.min(awayMs, this.offlineCapMs())
    const offlineWindowReached = elapsed >= OFFLINE_MIN_AWAY_MS
    const shouldPersistSettlement = offlineWindowReached
    // v4: bekleyen geri dönüş bonusu korunur; yeni uzun yokluk varsa tutarı ÜSTÜNE eklenir.
    if (!this.hasPendingComeback()) {
      this.comebackPending = 0
      this.comebackSettlementAt = null
      this.comebackPresentedSettlementAt = null
    }
    if (awayMs >= COMEBACK_MIN_AWAY_MS && this.comebackClaimedDay !== todayKey()) {
      const days = Math.min(COMEBACK_MAX_DAYS, Math.floor(awayMs / COMEBACK_MIN_AWAY_MS))
      let perDay = 0
      for (const p of PRODUCERS) perDay += this.producerIncome(p)
      const bonus = Math.floor(perDay * 3 * days)
      if (bonus > 0) {
        this.comebackPending = (this.hasPendingComeback() ? this.comebackPending : 0) + bonus
        this.comebackSettlementAt = now
        this.comebackPresentedSettlementAt = null
        this.emit({ type: 'comeback_ready', amount: this.comebackPending })
      }
    }

    if (offlineWindowReached) {
      this.offlineSettledUntil = now
      const gameDaysAway = elapsed / MS_PER_GAME_DAY
      let amount = 0
      let perGameDay = 0
      for (const p of PRODUCERS) {
        const inc = this.producerIncome(p)
        perGameDay += inc
        amount += inc * gameDaysAway
      }
      const pending = Math.floor(amount)
      if (pending > 0) {
        // REW-11: taşınan tutar varsa dayanak tek pencereyi temsil etmez; döküm yazılmaz.
        this.offlineBasis = carriedOffline > 0 ? null : { gameDays: gameDaysAway, perGameDay, awayMs }
        this.pendingOfflineEarnings = carriedOffline + pending
        this.offlineRewardSettlementAt = now
        this.offlineRewardPresentedSettlementAt = null
      }
    }

    if (shouldPersistSettlement) {
      this.lastSaveTime = now
    }
    return this.pendingOfflineEarnings
  }

  discardPendingOffline(): void {
    this.pendingOfflineEarnings = 0
    this.offlineRewardSettlementAt = null
    this.offlineRewardPresentedSettlementAt = null
  }

  discardComeback(): void {
    this.comebackPending = 0
    this.comebackSettlementAt = null
    this.comebackPresentedSettlementAt = null
    this.comebackClaimedDay = todayKey()
  }

  claimOfflineReward(expectedSettlementAt: number, multiplier = 1): number {
    const settlementAt = this.validRewardSettlementIdentity(expectedSettlementAt)
    if (!this.hasPendingOfflineReward() || settlementAt === null || settlementAt !== this.offlineRewardSettlementAt) return 0

    const baseAmount = Math.floor(this.pendingOfflineEarnings)
    const safeMultiplier = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1
    const amount = Math.floor(baseAmount * safeMultiplier)

    this.pendingOfflineEarnings = 0
    this.offlineRewardSettlementAt = null
    this.offlineRewardPresentedSettlementAt = null

    if (amount <= 0) return 0
    // ENG-04: offline kazanç NAKİT olarak verilir ama totalEarned/IPO ilerlemesi/görev sayaçlarına
    // yazılmaz (cihaz saati ileri alınarak tek talepte IPO çubuğu doldurulamasın).
    this.addMoneyRaw(amount)
    this.recordMoneyTx(amount, 'credit', 'offline_reward', false, { settlementAt })
    this.emit({ type: 'offline_earnings', amount })
    // Diğer taleplerle aynı: talep, açılmış başarıları da öder (ödül kartı bunu önceden gösterir: preview = kredi).
    this.checkAchievements()
    return amount
  }

  /** Reklam izlendikten sonra offline kazanc? topla */
  claimOfflineViaAd(multiplier = 1): number {
    return this.claimOfflineReward(this.offlineRewardSettlementAt ?? 0, multiplier)
  }

  activateAdBoost(): void {
    this.adBoostLabel = 'Reklam boost'
    this.adBoostEmoji = '📺'
    this.adIncomeBoostUntil = Date.now() + AD_BOOST_DURATION_MS
    this.emit({ type: 'ad_boost', until: this.adIncomeBoostUntil })
  }

  isAdBoostActive(): boolean {
    return Date.now() < this.adIncomeBoostUntil
  }

  adBoostRemainingMs(): number {
    return Math.max(0, this.adIncomeBoostUntil - Date.now())
  }

  activateShopBoost(): void {
    this.shopBoostLabel = 'Mağaza boost'
    this.shopBoostEmoji = '🛒'
    this.shopBoostUntil = Date.now() + 15 * 60_000
    this.emit({ type: 'ad_boost', until: this.shopBoostUntil })
  }

  isShopBoostActive(): boolean {
    return Date.now() < this.shopBoostUntil
  }

  shopBoostRemainingMs(): number {
    return Math.max(0, this.shopBoostUntil - Date.now())
  }

  activateUpgradeDiscount(): void {
    this.upgradeDiscountActive = true
  }

  incrementAdvisorBuy(): void {
    this.advisorBuys++
    this.checkAchievements()
  }

  buyUndergroundTreeNode(nodeId: string): boolean {
    const node = treeNodeDef(nodeId)
    if (!node) return false
    const level = this.undergroundTree[nodeId] ?? 0
    if (level >= node.maxLevel) return false
    const cost = treeNodeCost(node, level)
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'underground_tree', id: nodeId } })
    this.undergroundTree[nodeId] = level + 1
    this.emit({ type: 'underground_action', actionId: nodeId })
    this.emit({ type: 'money_changed' })
    return true
  }

  marketNewsStockTickerId(): string | null {
    const n = this.activeMarketNewsDef()
    if (!n) return null
    if (n.id === 'bull' || n.id === 'bear' || n.id === 'crypto') return 'tech'
    if (n.id === 'logistics') return 'industrial'
    if (n.id === 'ecom') return 'tech'
    return null
  }

  claimDailyReward(): number {
    const today = todayKey()
    if (this.dailyLastClaim === today) return 0
    const yesterday = yesterdayKey()
    const streakBroken = this.dailyLastClaim !== null && this.dailyLastClaim !== yesterday
    if (this.dailyLastClaim === yesterday) {
      this.dailyStreak = Math.min(this.dailyStreak + 1, 30)
    } else {
      this.dailyStreak = 1
    }
    this.dailyLastClaim = today
    let amount = calcDailyLoginReward(this.dailyStreak, this.incomePerDay())
    for (const ms of STREAK_MILESTONES) {
      if (this.dailyStreak >= ms && !this.streakMilestonesClaimed.includes(ms)) {
        this.streakMilestonesClaimed.push(ms)
        amount += streakMilestoneBonus(ms)
        this.awardBadge(`streak_${ms}`)
        this.triggerStoryBeat(`streak_${ms}`)
      }
    }
    this.creditMoney(amount, { source: 'reward', countsAsEarned: true, metadata: { kind: 'daily_login' } })
    this.updateMissionProgress('claim_daily', 1)
    this.emit({ type: 'daily_reward', amount, streak: this.dailyStreak })
    if (streakBroken && this.dailyStreak === 1) {
      // streak was reset — UI shows warning via peekDailyStreakReset before claim
    }
    this.checkAchievements()
    this.syncCampaignProgress()
    return amount
  }

  canClaimDaily(): boolean {
    return this.dailyLastClaim !== todayKey()
  }

  /** v4: bugünkü talepte uygulanacak seri — claimDailyReward ile aynı kural (kırılmış seri 1'e döner). */
  nextDailyStreak(): number {
    if (this.dailyLastClaim === todayKey()) return this.dailyStreak
    return this.dailyLastClaim === yesterdayKey() ? Math.min(this.dailyStreak + 1, 30) : 1
  }

  /** v4: günlük ödül önizlemesi = claimDailyReward'un kredilediği tutar (seri bonusu dahil). */
  dailyLoginRewardPreview(forStreak?: number): number {
    const streak = forStreak ?? this.nextDailyStreak()
    let amount = calcDailyLoginReward(streak, this.incomePerDay())
    for (const ms of STREAK_MILESTONES) {
      if (streak >= ms && !this.streakMilestonesClaimed.includes(ms)) amount += streakMilestoneBonus(ms)
    }
    return amount
  }

  openLuckyChest(): ChestLootResult | null {
    if (!this.luckyChestReady) return null
    this.luckyChestReady = false
    const loot = rollChestLoot(this.incomePerDay(), this.chestPityCounter, false)
    this.applyChestLootResult(loot)
    return loot
  }

  incrementRewardedAdCount(): void {
    const today = todayKey()
    if (this.rewardedAdsDay !== today) {
      this.rewardedAdsDay = today
      this.rewardedAdsToday = 0
    }
    this.rewardedAdsToday++
  }

  /** H1-11: görev üretiminin oyuncu durumu (yapılamayacak görev önerilmez). */
  missionContext(): MissionContext {
    const hasIllegalBusiness = PRODUCERS.some((p) => p.illegal && (this.producers[p.id] ?? 0) > 0)
    const canAutoBuy = PRODUCERS.some((p) => (this.producers[p.id] ?? 0) > 0 && this.canAutoBuyFirm(p.id))
    return { hasIllegalBusiness, canAutoBuy, marketOpen: this.isMarketUnlocked(), seasonOpen: this.totalEarned >= 1_000_000 }
  }

  ensureMissions(): void {
    const today = todayKey()
    if (this.missionsDay === today && this.missions.length > 0) return
    this.missionsDay = today
    this.missions = generateDailyMissions(today, this.missionContext())
    this.sessionEarned = 0
    this.businessesBoughtSession = 0
    this.upgradesBoughtSession = 0
  }

  private updateMissionProgress(type: MissionProgress['type'], amount: number): void {
    this.ensureMissions()
    for (const m of this.missions) {
      if (m.claimed || m.type !== type) continue
      m.progress = Math.min(m.target, m.progress + amount)
      if (this.ownerFlag('instant_missions')) m.progress = m.target
      if (m.progress >= m.target && !m.notified) {
        m.notified = true
        this.emit({ type: 'mission_complete', mission: m })
      }
    }
  }

  claimMission(missionId: string, doubleWithAd = false): { money: number; boostMinutes: number } {
    const m = this.missions.find((x) => x.id === missionId)
    if (!m || m.claimed || m.progress < m.target) return { money: 0, boostMinutes: 0 }
    m.claimed = true
    let money = 0
    let boostMinutes = 0
    if (m.rewardMoney > 0) {
      money = m.rewardMoney * (doubleWithAd ? 2 : 1)
      this.creditMoney(money, { source: 'reward', countsAsEarned: true, metadata: { kind: 'mission', id: missionId } })
    }
    if (m.rewardBoostMinutes > 0) {
      boostMinutes = m.rewardBoostMinutes * (doubleWithAd ? 2 : 1)
      this.grantPendingBoost('income_2x', boostMinutes * 60_000, 'Görev bonusu', '📋', 'boost_label_mission')
    }
    this.addSeasonXp(50)
    return { money, boostMinutes }
  }

  hireManager(producerId: string, withDiscount = false): boolean {
    if (hasManager(this.managers, producerId)) return false
    const def = PRODUCER_BY_ID.get(producerId)
    if (!def) return false
    const owned = this.producers[producerId] ?? 0
    if (owned <= 0) return false
    let cost = managerCost(def.baseIncome, owned)
    const treeDisc = managerCostDiscount(this.prestigeTree)
    if (withDiscount || this.managerDiscountActive) cost = Math.floor(cost * 0.5)
    else if (treeDisc > 0) cost = Math.floor(cost * (1 - treeDisc))
    if (this.prestigeShopPurchased.includes('manager_discount')) cost = Math.floor(cost * 0.85)
    if (!this.canAfford(cost)) return false
    this.money -= cost
    this.recordMoneyTx(cost, 'debit', 'manager_hire', false, { firm: producerId })
    this.managers[producerId] = true
    this.managerDiscountActive = false
    this.pendingUndo = {
      id: `mgr_${producerId}_${Date.now()}`,
      kind: 'manager_hire',
      label: fmt('undo_manager_fmt', { name: producerName(def) }),
      cost: Math.max(500, Math.floor(cost * 0.25)),
      expiresAt: Date.now() + 60_000,
      producerId,
    }
    this.emit({ type: 'undo_available', label: this.pendingUndo.label, cost: this.pendingUndo.cost, undoId: this.pendingUndo.id })
    this.emit({ type: 'manager_hired', producerId })
    this.emit({ type: 'money_changed' })
    this.checkAchievements()
    this.recordDailyEvent('manager_hired')
    return true
  }

  activateManagerDiscount(): void {
    this.managerDiscountActive = true
  }

  stockBuy(tickerId: string, shares: number): boolean {
    const { cost, bought } = buyShares(this.stock, tickerId, shares, this.money)
    if (bought <= 0) return false
    this.emit({ type: 'stock_trade', action: 'buy', amount: bought })
    this.debitMoney(cost, { source: 'stock_buy', metadata: { ticker: tickerId, shares: bought } })
    this.updateMissionProgress('stock_trade', 1)
    this.checkAchievements()
    this.recordDailyEvent('market_action_completed')
    return true
  }

  /** H2-12: pozisyon maliyet tabanı (alış komisyonu dahil ödenen toplam). */
  stockCostBasis(ticker: { avgBuyPrice: number }, qty: number): number {
    return (Number.isFinite(ticker.avgBuyPrice) ? ticker.avgBuyPrice : 0) * Math.max(0, qty)
  }

  stockSell(tickerId: string, shares: number): boolean {
    // Gerçekleşen kâr/zarar: SATIŞTAN ÖNCE ortalama maliyetten hesaplanır.
    const avgBefore = this.stock.tickers[tickerId]?.avgBuyPrice ?? 0
    const { revenue, sold } = sellShares(this.stock, tickerId, shares)
    if (sold <= 0) return false
    const costBasis = avgBefore * sold
    const realizedProfit = Math.max(0, revenue - costBasis) // yalnız kâr kazanç sayılır; ana para DEĞİL
    // Finans varisi: gerçekleşen KÂRA ek pay (anaparaya değil).
    const heirStockExtra = Math.floor(realizedProfit * (this.activeHeirRole()?.stockBonus ?? 0))
    this.creditMoney(revenue + heirStockExtra, { source: 'stock_sell', countsAsEarned: false, earnedAmount: realizedProfit + heirStockExtra, metadata: { ticker: tickerId, shares: sold, heirBonus: heirStockExtra } })
    this.emit({ type: 'stock_trade', action: 'sell', amount: sold })
    this.updateMissionProgress('stock_trade', 1)
    this.recordDailyEvent('market_action_completed')
    return true
  }

  activateStockHint(hours = 1): void {
    this.stock.trendHintUntil = Date.now() + hours * 3600_000
  }

  /** @deprecated v4: ücretsiz borsa ipucu düğümü kaldırıldı; her zaman false. */
  isStockHintFree(): boolean {
    return false
  }

  claimWeeklyReward(doubleWithAd = false): number {
    this.ensureWeekly()
    if (this.weekly.claimed || this.weekly.progress < this.weekly.target) return 0
    this.weekly.claimed = true
    if (doubleWithAd) this.weekly.adDoubled = true
    const reward = this.weeklyRewardPreview() * (doubleWithAd ? 2 : 1)
    this.creditMoney(reward, { source: 'reward', countsAsEarned: true, metadata: { kind: 'weekly' } })
    return reward
  }

  doubleWeeklyWithAd(): void {
    this.weekly.adDoubled = true
  }

  ownerGrantMoney(amount: number): void {
    this.creditMoney(amount, { source: 'misc', countsAsEarned: true, metadata: { kind: 'owner_grant' } })
  }

  ownerClearHeat(): void {
    this.illegalHeat = 0
    this.heatWasCritical = false
    this.emit({ type: 'illegal_heat', heat: 0 })
  }

  ownerUnlockAllBusinesses(): void {
    for (const p of PRODUCERS) {
      if ((this.producers[p.id] ?? 0) < 1) {
        this.producers[p.id] = 1
        if (!this.codexUnlockDates[p.id]) this.codexUnlockDates[p.id] = todayKey()
      }
    }
    this.emit({ type: 'money_changed' })
    this.checkAchievements()
  }

  ownerUnlockAllUpgrades(): void {
    for (const u of UPGRADES) this.purchasedUpgrades.add(u.id)
    this.emit({ type: 'money_changed' })
  }

  ownerMaxSeason(): void {
    this.ensureSeason()
    this.season.xp = xpForTier(SEASON_MAX_TIER)
    this.emit({ type: 'season_updated', xp: this.season.xp, tier: SEASON_MAX_TIER })
  }

  ownerCompleteWeekly(): void {
    this.ensureWeekly()
    this.weekly.progress = this.weekly.target
    this.emit({ type: 'weekly_updated', progress: this.weekly.progress, target: this.weekly.target })
  }

  ownerResetDailyClaim(): void {
    this.dailyLastClaim = null
  }

  ownerTriggerSurpriseInvestor(): void {
    this.grantPendingBoost('income_2x', 30_000, 'Yatırımcı', '💎', 'boost_label_investor')
    this.emit({ type: 'surprise_investor', until: 0 })
  }

  getWeeklyEventDef() {
    this.ensureWeekly()
    return getWeeklyDef(this.weekly)
  }

  resetProgress(): void {
    this.money = 0
    this.totalEarned = 0
    this.lastRankIndex = 0
    this.totalClicks = 0
    this.producers = {}
    this.firmMaxedSeen = {}
    for (const p of PRODUCERS) {
      this.producers[p.id] = 0
      this.managers[p.id] = false
    }
    this.purchasedUpgrades.clear()
    this.assetPaid = {}
    this.prestigePoints = 0
    this.lifetimePrestige = 0
    this.ipoCount = 0
    this.lifetimeTotalEarned = 0
    this.research = {}
    for (const r of RESEARCH_NODES) this.research[r.id] = 0
    this.achievements.clear()
    this.missions = []
    this.missionsDay = ''
    this.comboBest = 0
    this.stock = createStockState()
    this.bank = createBankState()
    this.weekly = createWeeklyState()
    this.milestonesReached = []
    this.playTimeMs = 0
    this.firstBusinessPlayTimeMs = null
    this.gameTimeMs = 0
    this.tutorialDone = false
    this.onboardingComplete = false
    this.dailyGoalEarned = 0
    this.dailyGoalDay = dailyGoalDayKey()
    this.dailyGoalClaimed = false
    this.season = createSeasonState()
    this.chestPityCounter = 0
    this.chestTickets = 0
    this.campaign = createCampaignState()
    this.prestigeTree = {}
    this.managerAutoBuy = {}
    for (const p of PRODUCERS) this.managerAutoBuy[p.id] = false
    this.nightEarningsSession = 0
    this.forcedUnlocks.clear()
    this.illegalHeat = 0
    this.unlockedThemes = new Set(['default', 'light', 'dark'])
    this.activeTheme = 'light'
    this.codexUnlockDates = {}
    this.undergroundCooldowns = {}
    this.heatShieldUntil = 0
    this.heatProtectionUntil = 0
    this.launderingUntil = 0
    this.pendingOfflineEarnings = 0
    this.offlineRewardSettlementAt = null
    this.offlineRewardPresentedSettlementAt = null
    this.comebackPending = 0
    this.comebackSettlementAt = null
    this.comebackPresentedSettlementAt = null
    this.comebackClaimedDay = null
    this.comebackClaimed = false
    this.surpriseInvestorUntil = 0
    this.surpriseInvestorDay = ''
    this.pendingBoosts = []
    this.seenStoryBeats.clear()
    this.earnedBadges.clear()
    this.streakMilestonesClaimed = []
    this.reputation = REPUTATION_START
    this.rivals = createRivalsState()
    this.rivalWasAhead.clear()
    this.lastRivalTickDay = 0
    this.lastDynastyGameDay = 0
    this.lastMarketNewsGameDay = 0
    this.passiveRecent = []
    this.chronicle = []
    this.legacyMonuments = []
    this.victoriesUnlocked = []
    this.totalRaidsCaught = 0
    this.presidentSeasons = 0
    this.presidentSinceSeasonKey = null
    this.lastWorldStageId = 'local'
    this.childCrises = []
    this.diseases = []
    this.siblings = generateSiblings()
    this.fameState = createFameState()
    this.karma = 0
    this.emit({ type: 'money_changed' })
  }

  /** Onboarding'de seçilen karakter profilini uygula (yalnız yeni oyunda bir kez). */
  setCharacterProfile(profile: CharacterProfile): void {
    this.characterProfile = { ...profile }
    this.emit({ type: 'money_changed' })
  }

  /** Aktif varisin rol tanımı (varis bonusları) */
  activeHeirRole() {
    return heirRoleDef(effectiveHeirRoleId(this.activeHeirChild()))
  }

  private activeHeirChild() {
    return this.dynasty.dynastyBonusId
      ? this.dynasty.children.find((c) => c.id === this.dynasty.dynastyBonusId) ?? null
      : null
  }

  /** Aktif varisin MESLEK etkileri (ENG2-05). */
  heirCareerEffects() {
    return childCareerEffects(this.activeHeirChild()?.career)
  }

  private heirIllegalBonus(): number {
    return this.activeHeirRole()?.illegalBonus ?? 0
  }

  heirReputationBonus(): number {
    return (this.activeHeirRole()?.reputationBonus ?? 0) + this.heirCareerEffects().reputationGain
  }

  setHeirRole(childId: string, role: HeirRoleId): void {
    const child = this.dynasty.children.find((c) => c.id === childId)
    if (!child) return
    child.heirRole = role
    const def = heirRoleDef(role)
    this.addGazette(fmt('gz_child_role', { child: child.name, role: def?.name ?? role }), 'player')
    this.emit({ type: 'dynasty_update', kind: 'heir_role', name: child.name })
  }

  inheritancePreview(): { transferPct: number; reason: string[] } {
    const heir = this.dynasty.dynastyBonusId
      ? this.dynasty.children.find((c) => c.id === this.dynasty.dynastyBonusId)
      : null
    const hasLawyerHeir = effectiveHeirRoleId(heir) === 'hukukcu'
    const base = calculateInheritance(
      !!this.dynasty.hasWill,
      !!this.dynasty.hasTrust,
      !!this.dynasty.dynastyBonusId,
      this.illegalHeat,
      hasLawyerHeir,
      this.dynasty.children.length,
    )
    const role = heirRoleDef(effectiveHeirRoleId(heir))
    if (role?.inheritanceBonus) {
      base.transferPct = Math.min(0.95, base.transferPct + role.inheritanceBonus)
      base.reason.push(`${role.name}: +%${Math.round(role.inheritanceBonus * 100)}`)
    }
    if (this.dynasty.hasFamilyConstitution && this.dynasty.children.length > 1) {
      base.transferPct = Math.min(0.95, base.transferPct + 0.05)
      base.reason.push('Aile anayasası: +%5')
    }
    const aileOfisi = aileOfisiInheritanceBonus(this.departments['aile_ofisi'] ?? 0)
    if (aileOfisi > 0) {
      base.transferPct = Math.min(0.95, base.transferPct + aileOfisi)
      base.reason.push(`Aile Ofisi: +%${Math.round(aileOfisi * 100)}`)
    }
    return base
  }

  prepareWill(): boolean {
    const cost = 100_000
    if (this.dynasty.hasWill) return false
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'will' } })
    this.dynasty.hasWill = true
    this.addGazette(requiredDomainText('gz_will_prepared'), 'player')
    this.emit({ type: 'money_changed' })
    this.emit({ type: 'dynasty_update', kind: 'will' })
    return true
  }

  createFamilyTrust(): boolean {
    const cost = 500_000
    if (this.dynasty.hasTrust) return false
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'family_trust' } })
    this.dynasty.hasTrust = true
    this.addGazette(requiredDomainText('gz_foundation'), 'player')
    this.emit({ type: 'money_changed' })
    this.emit({ type: 'dynasty_update', kind: 'trust' })
    return true
  }

  writeFamilyConstitution(): boolean {
    const cost = 250_000
    if (this.dynasty.hasFamilyConstitution) return false
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'constitution' } })
    this.dynasty.hasFamilyConstitution = true
    this.addGazette(requiredDomainText('gz_constitution'), 'player')
    this.emit({ type: 'money_changed' })
    this.emit({ type: 'dynasty_update', kind: 'constitution' })
    return true
  }

  sampleNetWorth(now: number): void {
    if (now - this.lastNetWorthSample < 10_000) return
    this.lastNetWorthSample = now
    this.netWorthHistory.push(Math.round(this.financeNetWorth()))
    if (this.netWorthHistory.length > 60) this.netWorthHistory.shift()
  }

  pushNetWorthSample(): void {
    this.netWorthHistory.push(Math.round(this.financeNetWorth()))
    if (this.netWorthHistory.length > 60) this.netWorthHistory.shift()
  }

  private departmentTaskContext() {
    const leveledFirms = Object.values(this.producerLevels).filter((l) => l >= 2).length
    const ownedBusinesses = Object.values(this.producers).filter((n) => n > 0).length
    const researchNodes = Object.values(this.research).filter((l) => l > 0).length
    const rivalDeals = this.rivals.filter((r) => r.relation === 'allied' || r.relation === 'merged').length
    return {
      leveledFirms,
      netWorth: this.financeNetWorth(),
      ownedBusinesses,
      heat: this.illegalHeat,
      hasInsurance: this.insurance.business || this.insurance.illegal || this.insurance.dynasty,
      researchNodes,
      rivalDeals,
      hasWill: !!this.dynasty.hasWill,
    }
  }

  departmentTaskReady(id: DepartmentId): boolean {
    if (this.departmentTasksClaimed.includes(id)) return false
    // H1-08: kilitli departmanın görevi ödül vermez (ücretsiz seviye + itibar yalnız açık departmanda)
    if (!this.isDepartmentUnlocked(id)) return false
    return isDepartmentTaskComplete(id, this.departmentTaskContext())
  }

  claimDepartmentTask(id: DepartmentId): boolean {
    if (!this.departmentTaskReady(id)) return false
    this.departmentTasksClaimed.push(id)
    const level = this.departments[id] ?? 0
    if (level < DEPARTMENT_MAX_LEVEL) this.departments[id] = level + 1
    this.addReputation(5)
    const def = departmentDef(id)
    this.addGazette(fmt('gz_mentor_quest_done', { name: departmentName(def) }), 'player')
    this.emit({ type: 'money_changed' })
    return true
  }

  departmentLevel(id: DepartmentId): number {
    return this.departments[id] ?? 0
  }

  isDepartmentUnlocked(id: DepartmentId): boolean {
    return this.totalEarned >= departmentDef(id).unlockAt
  }

  isMarketUnlocked(): boolean {
    if (this.financeNetWorth() >= 50_000) return true
    if (this.characterBackground === 'finansci') return true
    if (this.career.jobId === 'banka_calisani' && this.career.level >= 3) return true
    return false
  }

  marketLockReason(): string | null {
    if (this.isMarketUnlocked()) return null
    return 'Açmak için: 50.000₺ net değer · veya Finansçı geçmiş · veya Banka Çalışanı (Seviye 3)'
  }

  becomeEntrepreneur(): void {
    if (this.financeNetWorth() < FIRST_GOAL_TARGET) return
    this.career.isEntrepreneur = true
    this.career.firstGoalComplete = true
  }

  setChildEducationPath(childId: string, path: ChildEducationPath): void {
    const child = this.dynasty.children.find((c) => c.id === childId)
    if (!child) return
    child.educationPath = path
    const pathDef = CHILD_EDUCATION_PATHS.find((p) => p.id === path)
    this.addGazette(fmt('gz_child_education', { child: child.name, path: pathDef?.name ?? path }), 'player')
    this.emit({ type: 'dynasty_update', kind: 'child_education', name: child.name })
  }

  /**
   * H2-04/H3-10 — "Firma" ve "birim" sayılarının TEK tanımı. Firma = elinde en az 1 birim olan her işletme türü
   * (imparatorluk/spor/yasa dışı dahil); birim = tüm adetlerin toplamı. `legalFirms/legalUnits` ayrı alt toplam
   * (UI "normal firma" demek isterse). `firmsIncome` = günlük kırılımdaki "Firmalar" satırı (tek tanım);
   * `otherIncome` = hanedan + karakter bonusu. Home, Firmalar ve Profil BUNU kullanır.
   */
  ownedFirmStats(): { firms: number; units: number; unitCap: number; legalFirms: number; legalUnits: number; empireFirms: number; empireUnits: number; firmsIncome: number; otherIncome: number } {
    let firms = 0, units = 0, unitCap = 0, empireFirms = 0, empireUnits = 0, firmsIncome = 0
    for (const p of PRODUCERS) {
      const n = this.producers[p.id] ?? 0
      if (n <= 0) continue
      firms++
      units += n
      unitCap += maxUnitsFor(p)
      firmsIncome += this.producerIncome(p)
      const emp = p.category === 'sport' || p.category === 'politics' || p.category === 'dark' || p.category === 'luxury' || p.category === 'science' || p.category === 'finance' || !!p.illegal
      if (emp) { empireFirms++; empireUnits += n }
    }
    return { firms, units, unitCap, legalFirms: firms - empireFirms, legalUnits: units - empireUnits, empireFirms, empireUnits, firmsIncome, otherIncome: this.dynastyPassiveIncome + this.characterIncomeDailyBonus }
  }

  /** Her oyun günü kesilen sigorta primi (tickInsurance ve günlük kırılım TEK formül). */
  dailyInsurancePremium(): number {
    const totalBiz = Object.values(this.producers).reduce((a, b) => a + (b ?? 0), 0)
    return insuranceDailyCost(this.insurance, totalBiz, this.ipoCount, this.incomePerDay())
  }

  /**
   * H3-06 — Bir sonraki AYLIK borcun tek kaynağı: yaşam tarzı (profil gider çarpanıyla) + hobi ücreti; kira
   * geliri ayrı. Ekranda gösterilen = tick'in düştüğü. `canPay` false ise ödeme atlanır (olay + gazete yayınlanır).
   */
  /**
   * Arayüz sözleşmesi: bir sonraki aylık borcun TÜM kalemleri (kira/yaşam × profil çarpanı, hobi ücreti) —
   * gösterilen = tick'in düştüğü. `dueDay` = borcun düşeceği oyun günü.
   */
  monthlyBill(): { lines: { key: string; labelKey: string; amount: number }[]; total: number; dueDay: number } {
    const b = this.nextMonthlyBill()
    return {
      lines: b.lines.map((l) => ({ key: l.id, labelKey: l.id === 'lifestyle' ? 'settle_lifestyle_monthly' : 'settle_hobby_monthly', amount: l.amount })),
      total: b.total,
      dueDay: gameDay(this.gameTimeMs) + b.daysUntil,
    }
  }

  nextMonthlyBill(): { lines: { id: 'lifestyle' | 'hobby'; amount: number }[]; total: number; rentalIncome: number; daysUntil: number; canPay: boolean } {
    const lines: { id: 'lifestyle' | 'hobby'; amount: number }[] = []
    const ls = Math.round(lifestyleMonthlyExpense(this.lifestyle) * this.profileExpenseMult)
    if (ls > 0) lines.push({ id: 'lifestyle', amount: ls })
    const hob = this.hobby.hobbyId ? hobbyMonthlyCost(this.hobby) : 0
    if (hob > 0) lines.push({ id: 'hobby', amount: hob })
    const total = lines.reduce((a, l) => a + l.amount, 0)
    const day = gameDay(this.gameTimeMs)
    const r = day % 30
    return { lines, total, rentalIncome: Math.round(lifestyleRentalIncome(this.lifestyle)), daysUntil: r === 0 ? 30 : 30 - r, canPay: this.money >= total }
  }

  /**
   * TUR14 — Günlük yerleşim (settlement) için TEK KAYNAK. Hem tick (gün değişimi)
   * hem de UI bu metodu kullanır; böylece gösterilen kırılım her zaman gerçekten
   * ödenen tutara eşittir (gösterilip-ödenmeyen kalem yoktur).
   *
   * `businessIncome` === `incomePerDay()` (firmalar + hanedan + karakter günlük
   * bonusu). Karakter günlük bonusu, kariyer maaşıyla ÇİFT SAYILMAZ: biri pasif
   * karakter-mesleği bonusu (incomePerDay içinde), diğeri aktif istihdam maaşıdır
   * (applyDailyWage ile günde bir kez ödenir).
   */
  dailySettlementBreakdown(): {
    lines: { source: MoneySource; labelKey: string; value: number }[]
    /** H2-03: günlük DEĞİL ama düzenli olan kalemler (aylık gider/kira/hobi, faiz tahakkuku); `perDay` = günlük eşdeğeri, toplama KATILMAZ. */
    periodic: { id: 'lifestyle_monthly' | 'hobby_monthly' | 'rental_income' | 'loan_interest' | 'deposit_interest'; labelKey: string; value: number; perDay: number }[]
    businessIncome: number
    careerWage: number
    managerSalary: number
    insurance: number
    total: number
  } {
    const firms = PRODUCERS.reduce((sum, p) => sum + this.producerIncome(p), 0)
    const dynasty = this.dynastyPassiveIncome
    const character = this.characterIncomeDailyBonus
    const careerWage = this.career.isEntrepreneur ? 0 : dailyCareerWage(this.career)
    const managerSalary = this.assignedManagerDailySalary()
    const marketCost = this.undergroundMarketDailyCost()
    const businessIncome = firms + dynasty + character // == incomePerDay()
    const lines: { source: MoneySource; labelKey: string; value: number }[] = []
    if (firms > 0) lines.push({ source: 'daily_business_income', labelKey: 'settle_firms', value: firms })
    if (dynasty > 0) lines.push({ source: 'dynasty_income', labelKey: 'settle_dynasty', value: dynasty })
    if (character > 0) lines.push({ source: 'misc', labelKey: 'settle_character_bonus', value: character })
    if (careerWage > 0) lines.push({ source: 'career_salary', labelKey: 'settle_career', value: careerWage })
    if (managerSalary > 0) lines.push({ source: 'manager_salary', labelKey: 'settle_manager_salary', value: -managerSalary })
    if (marketCost > 0) lines.push({ source: 'expense', labelKey: 'settle_underground_market', value: -marketCost })
    // H2-03: her oyun günü defterden gerçekten düşen sigorta primi (tickInsurance ile AYNI formül).
    const insurance = this.dailyInsurancePremium()
    if (insurance > 0) lines.push({ source: 'expense', labelKey: 'settle_insurance', value: -insurance })
    const periodic: ReturnType<GameState['dailySettlementBreakdown']>['periodic'] = []
    const bill = this.nextMonthlyBill()
    const monthDays = 30
    for (const l of bill.lines) periodic.push({ id: l.id === 'lifestyle' ? 'lifestyle_monthly' : 'hobby_monthly', labelKey: l.id === 'lifestyle' ? 'settle_lifestyle_monthly' : 'settle_hobby_monthly', value: -l.amount, perDay: -l.amount / monthDays })
    if (bill.rentalIncome > 0) periodic.push({ id: 'rental_income', labelKey: 'settle_rental_income', value: bill.rentalIncome, perDay: bill.rentalIncome / monthDays })
    const tickPerDay = MS_PER_GAME_DAY / INTEREST_TICK_MS
    const proj = projectInterestTick(this.bank, this.stock.centralBankRate ?? 0.02)
    if (proj.loanCost > 0) periodic.push({ id: 'loan_interest', labelKey: 'settle_loan_interest', value: -proj.loanCost, perDay: -proj.loanCost * tickPerDay })
    if (proj.depositGain + proj.bondGain > 0) periodic.push({ id: 'deposit_interest', labelKey: 'settle_deposit_interest', value: proj.depositGain + proj.bondGain, perDay: (proj.depositGain + proj.bondGain) * tickPerDay })
    return { lines, periodic, businessIncome, careerWage, managerSalary, insurance, total: businessIncome + careerWage - managerSalary - marketCost - insurance }
  }

  /**
   * TUR15-B — Şirket ekonomisinin salt-okunur merkezi snapshot'ı (tek kaynak).
   * State değiştirmez, hiçbir alanı save edilmez; UI ekonomik değerleri yalnız
   * buradan okur. Ayrıntı: `CompanyEconomy.ts`.
   */
  companyEconomySnapshot(): CompanyEconomySnapshot {
    return buildCompanyEconomySnapshot(this)
  }

  incomeBreakdown(): { label: string; value: number; color: 'green' | 'blue' | 'cyan' | 'gold' | 'red' | 'purple' }[] {
    const legalTotal = this.legalIncomePerDay()
    const illegal = this.illegalIncomePerDay()
    const stockYield = portfolioValue(this.stock) * 0.002
    const rentalIncome = lifestyleRentalIncome(this.lifestyle)
    const careerWage = this.career.isEntrepreneur ? 0 : dailyCareerWage(this.career)
    const franchiseShare = franchiseIncomeBonus(this.franchises)
    const franchiseIncome = legalTotal * (franchiseShare / (1 + franchiseShare)) + this.branchIncomeTotal()
    const legalCore = Math.max(0, legalTotal - franchiseIncome)
    const out: { label: string; value: number; color: 'green' | 'blue' | 'cyan' | 'gold' | 'red' | 'purple' }[] = []
    if (legalCore > 0) out.push({ label: 'Legal İşletmeler', value: legalCore, color: 'green' })
    if (franchiseIncome > 0) out.push({ label: 'Şehir/Franchise', value: franchiseIncome, color: 'purple' })
    if (stockYield > 0) out.push({ label: 'Borsa/Piyasa', value: stockYield, color: 'blue' })
    if (rentalIncome > 0) out.push({ label: 'Kira/Yaşam', value: rentalIncome, color: 'cyan' })
    if (careerWage > 0) out.push({ label: 'Kariyer/Maaş', value: careerWage, color: 'gold' })
    if (illegal > 0) out.push({ label: 'Illegal', value: illegal, color: 'red' })
    return out
  }

  estimatedMonthlyExpense(): number {
    const lifestyleExp = lifestyleMonthlyExpense(this.lifestyle)
    const loanInterest = this.bank.loan * (this.stock.centralBankRate ?? 0.02) / 12
    const insuranceExp = insuranceDailyCost(this.insurance) * 30
    return Math.floor(lifestyleExp + loanInterest + insuranceExp)
  }

  /**
   * Salt-okunur: `addReputation(delta)` bu itibar değişimini (kişilik / varis / geçmiş çarpanlarıyla) GERÇEKTE
   * kaç puan yapar. Kartlarda gösterilen "İtibar +10" ile uygulanan aynı olsun diye UI bunu okur.
   */
  reputationGainPreview(delta: number): number {
    if (delta <= 0) return delta
    delta = delta * personalityReputationMult(this.personality)
    delta *= 1 + this.heirReputationBonus()
    if (backgroundDef(this.characterBackground)?.id === 'sifirdan_gelen') delta *= 1.1
    return delta
  }

  addReputation(delta: number): void {
    if (delta === 0) return
    delta = this.reputationGainPreview(delta)
    const prev = this.reputation
    this.reputation = clampReputation(this.reputation + delta)
    if (this.reputation !== prev) {
      this.emit({ type: 'reputation_changed', reputation: this.reputation, delta: this.reputation - prev })
    }
  }

  recordChronicle(category: ChronicleEntry['category'], emoji: string, text: string): void {
    const entry = createChronicleEntry({
      gameDay: gameDay(this.gameTimeMs),
      generation: this.dynasty.generation,
      ipoEra: this.ipoCount,
      text,
      emoji,
      category,
    })
    this.chronicle = appendChronicle(this.chronicle, entry)
  }

  recordLegacyMonuments(): void {
    let best: ProducerDef | null = null
    for (const p of PRODUCERS) {
      if ((this.producers[p.id] ?? 0) <= 0) continue
      if (!best || p.tier > best.tier) best = p
    }
    if (!best || best.tier < 5) return
    const exists = this.legacyMonuments.some((m) => m.producerId === best!.id && m.ipoEra === this.ipoCount)
    if (exists) return
    this.legacyMonuments.push(createMonument(
      best.id,
      best.name,
      best.emoji,
      gameDay(this.gameTimeMs),
      this.dynasty.generation,
      this.ipoCount,
    ))
  }

  victoryContext(): VictoryContext {
    let illegalTypes = 0
    for (const p of PRODUCERS) {
      if (p.illegal && (this.producers[p.id] ?? 0) > 0) illegalTypes++
    }
    return {
      netWorth: this.financeNetWorth(),
      politicsLevel: this.empire.politics.level,
      presidentSeasons: this.presidentSeasons,
      dynastyGeneration: this.dynasty.generation,
      illegalTypesOwned: illegalTypes,
      totalRaidsCaught: this.totalRaidsCaught,
      alreadyUnlocked: [...this.victoriesUnlocked],
    }
  }

  checkVictoryConditions(): void {
    const newOnes = checkNewVictories(this.victoryContext())
    for (const id of newOnes) {
      if (this.victoriesUnlocked.includes(id)) continue
      this.victoriesUnlocked.push(id)
      const def = victoryDef(id)
      const unlock = mechanicForVictory(id)
      if (!this.victoryMechanics.includes(unlock.mechanic)) {
        this.victoryMechanics.push(unlock.mechanic)
      }
      this.recordChronicle('victory', def.emoji, `${def.name} — ${unlock.title} açıldı`)
      this.addGazette(fmt('gz_research_done', { name: this.playerName.trim() || 'Baron', path: def.name, title: unlock.title }), 'player')
      this.emit({ type: 'victory_unlocked', victoryId: id, name: def.name, emoji: def.emoji })
      this.emit({
        type: 'victory_mechanic_unlocked',
        victoryId: id,
        title: unlock.title,
        description: unlock.description,
        emoji: unlock.emoji,
      })
      this.emit({
        type: 'victory_achieved',
        victoryId: id,
        playerName: this.playerName || 'Baron',
        totalEarned: this.lifetimeTotalEarned,
        ipoCount: this.ipoCount,
        generation: this.dynasty.generation ?? 1,
        alignment: this.characterPathLabel(),
      })
    }
    this.refreshPlayerTitle()
  }

  checkWorldStage(): void {
    const stage = currentWorldStage(this.financeNetWorth())
    if (stage.id === this.lastWorldStageId) return
    this.lastWorldStageId = stage.id
    this.recordChronicle('world', stage.emoji, stage.headline)
    this.emit({ type: 'world_stage', stageId: stage.id, name: stage.name })
  }

  private tickPresidentSeasons(): void {
    if (this.empire.politics.level !== 'cumhurbaskan') {
      this.presidentSinceSeasonKey = null
      return
    }
    const key = gameSeasonKey(this.gameTimeMs)
    if (this.presidentSinceSeasonKey === null) {
      this.presidentSinceSeasonKey = key
      return
    }
    if (key !== this.presidentSinceSeasonKey) {
      this.presidentSeasons++
      this.presidentSinceSeasonKey = key
      this.checkVictoryConditions()
    }
  }

  private tickRivalFamilies(day: number): void {
    if (day === this.lastRivalTickDay) return
    this.lastRivalTickDay = day
    const { events, allianceOffer } = tickRivals(
      this.rivals,
      this.financeNetWorth(),
      this.producers,
      this.reputation,
      this.playerName,
      this.totalEarned,
    )
    for (const ev of events) {
      if (!this.shouldShowMinorRivalNotice(ev.rivalId, ev.kind, day)) continue
      this.addGazette(ev.headline, ev.kind === 'alliance' ? 'rival' : 'rival')
      this.emit({ type: 'rival_action', rivalId: ev.rivalId, headline: ev.headline })
    }
    const playerNW = this.financeNetWorth()
    for (const rival of this.rivals) {
      if (!isRivalUnlocked(rival.id, this.totalEarned)) {
        this.rivalWasAhead.delete(rival.id)
        continue
      }
      if (rival.relation === 'merged' || rival.relation === 'bankrupt') continue
      const isAhead = rival.netWorth > playerNW
      const wasAhead = this.rivalWasAhead.has(rival.id)
      if (isAhead && !wasAhead) {
        this.rivalWasAhead.add(rival.id)
        this.emit({ type: 'rival_surpassed', rivalName: rival.name, rivalWorth: rival.netWorth })
        this.addGazette(fmt('gz_rival_overtook', { rival: rival.name, worth: formatMoney(rival.netWorth) }), 'rival')
      } else if (!isAhead && wasAhead) {
        this.rivalWasAhead.delete(rival.id)
      }
    }
    if (allianceOffer && !this.pendingRivalOffer && this.rivalEventsUnlocked()) {
      this.pendingRivalOffer = allianceOffer
      this.emit({ type: 'rival_alliance_offer', offer: allianceOffer })
    }
    if (this.pendingRivalOffer && Date.now() > this.pendingRivalOffer.expiresAt) {
      this.pendingRivalOffer = null
    }
    this.tickCities()
    this.tickRivalEvents()
    this.checkWorldStage()
    this.checkVictoryConditions()
  }

  private shouldShowMinorRivalNotice(rivalId: string, kind: string, day: number): boolean {
    const key = `rival_minor:${rivalId}:${kind}`
    const lastDay = this.eventPacing.lastByDedupeKey[key]
    if (lastDay != null && day - lastDay < MINOR_RIVAL_NOTICE_COOLDOWN_DAYS) return false
    this.eventPacing.lastByDedupeKey[key] = day
    return true
  }

  /** H2-07: gerçekten aktif rakip aile sayısı (kilidi açık, iflas etmemiş, satın alınmamış/birleşmemiş). */
  activeRivalCount(): number {
    return this.rivals.filter((r) => isRivalUnlocked(r.id, this.totalEarned) && r.relation !== 'bankrupt' && r.relation !== 'merged').length
  }

  /** Rakip olayları için "anlamlı iş" kapısı (salt-okunur). */
  rivalEventsUnlocked(): boolean {
    const firms = Object.values(this.producers).reduce((a, b) => a + (b ?? 0), 0)
    return firms >= RIVAL_EVENT_MIN_FIRMS && this.incomePerDay() >= RIVAL_EVENT_MIN_INCOME_PER_DAY
  }

  private tickRivalEvents(): void {
    const day = gameDay(this.gameTimeMs)
    if (day === this.lastRivalEventDay) return
    this.lastRivalEventDay = day

    // Süresi dolan olaylar: eskiden SESSİZCE siliniyordu (bildirim yok, etki yok).
    // Cevap vermek ise reputationDamage + moneyDamage + seçenek ücreti demekti →
    // görmezden gelmek her seçenekten kârlıydı, yani oyunla ilgilenmek cezalıydı.
    // Artık cevapsız kalan saldırı hasarını uygular ve gazeteye düşer.
    const expiredEvents = this.activeRivalEvents.filter((e) => e.expiresAtDay <= day)
    this.activeRivalEvents = this.activeRivalEvents.filter((e) => e.expiresAtDay > day)
    for (const e of expiredEvents) {
      const red = guvenlikRivalReduction(this.departments['guvenlik'] ?? 0)
      if (e.reputationDamage > 0) {
        this.reputation = Math.max(0, this.reputation - e.reputationDamage * (1 - red))
      }
      if (e.moneyDamage > 0) {
        const dmgMoney = Math.min(Math.floor(e.moneyDamage * (1 - red)), Math.floor(this.money * RIVAL_EVENT_MAX_DAMAGE_CASH_FRACTION))
        if (dmgMoney > 0) this.debitMoney(dmgMoney, { source: 'expense', metadata: { kind: 'rival_ignored' } })
      }
      this.addGazette(`⚔️ ${e.headline}`, 'crisis')
    }

    // Only generate if no active rival event pending
    if (this.activeRivalEvents.length > 0) return
    // Kapı: anlamlı bir işi olmayan yeni oyuncuya rakip saldırısı yok; iki olay
    // arası asgari bekleme; nakit en az ucuz bir cevabı karşılayacak kadar.
    if (!this.rivalEventsUnlocked()) return
    if (day - this.lastRivalEventFiredDay < RIVAL_EVENT_COOLDOWN_DAYS) return
    if (this.money < RIVAL_EVENT_MIN_CASH) return

    // IPO/prestij sonrası totalEarned sıfırlanır, RefEmpirePage tüm rakipleri
    // isRivalUnlocked ile filtreleyip gizler ('🔒 kilitli' kartı gösterir).
    // Ama rivals dizisindeki eski attitude/relation verisi kalıyordu, bu yüzden
    // burası UI'da hiç görünmeyen bir rakipten saldırı üretebiliyordu: oyuncu
    // "⚔️ X sana savaş açtı" görüyor ama Rakipler sekmesinde X hiç yok.
    const hostile = this.rivals.filter((r) => isRivalUnlocked(r.id, this.totalEarned) && r.attitude < 0 && r.relation !== 'bankrupt' && r.relation !== 'merged')
    if (hostile.length === 0) return
    const rival = hostile[Math.floor(Math.random() * hostile.length)]!
    const event = generateRivalEvent(rival, this.financeNetWorth(), day, this.money)
    if (!event) return
    this.lastRivalEventFiredDay = day
    this.attachCityCounter(event)

    this.activeRivalEvents.push(event)
    this.addGazette(`⚔️ ${event.headline}`, 'rival')
    this.emit({ type: 'rival_event', event })
  }

  /**
   * Rakip saldırısı kuralı (TAPS2-04):
   *  - Ücretli bir cevap saldırıyı karşılar: hasar UYGULANMAZ, yalnız cevap bedeli ve cevabın itibar etkisi olur.
   *  - Ücretsiz cevap ("görmezden gel" / "bekle") süre dolmasıyla aynıdır: hasar uygulanır, ek itibar cezası YOKTUR
   *    (cevabın itibar etkisi eksiyse sıfırlanır; böylece görmezden gelmek süre dolmasından kötü olamaz).
   * `responseId` null ise "süre doldu" sonucunu verir. Salt-okunur; UI düğmede gerçek toplam bedeli gösterebilir.
   */
  rivalEventOutcome(eventId: string, responseId: string | null): {
    cost: number
    moneyDamage: number
    reputationDamage: number
    reputationDelta: number
    totalMoney: number
    waivesDamage: boolean
  } | null {
    const ev = this.activeRivalEvents.find((e) => e.id === eventId)
    if (!ev) return null
    const response = responseId === null ? null : ev.responses.find((r) => r.id === responseId)
    if (responseId !== null && !response) return null
    const waives = !!response && response.cost > 0
    const red = guvenlikRivalReduction(this.departments['guvenlik'] ?? 0)
    const moneyDamage = waives || ev.moneyDamage <= 0
      ? 0
      : Math.min(Math.floor(ev.moneyDamage * (1 - red)), Math.floor(this.money * RIVAL_EVENT_MAX_DAMAGE_CASH_FRACTION))
    const reputationDamage = waives || ev.reputationDamage <= 0 ? 0 : ev.reputationDamage * (1 - red)
    const cost = response?.cost ?? 0
    const reputationDelta = response ? (waives ? response.reputationDelta : Math.max(0, response.reputationDelta)) : 0
    return { cost, moneyDamage, reputationDamage, reputationDelta, totalMoney: moneyDamage + cost, waivesDamage: waives }
  }

  resolveRivalEvent(eventId: string, responseId: string): boolean {
    const ev = this.activeRivalEvents.find((e) => e.id === eventId)
    if (!ev) return false
    const response = ev.responses.find((r) => r.id === responseId)
    if (!response) return false
    // ÖNCE ödeme gücü kontrolü (parasız oyuncu 'buy_out' ile rakibi bedavaya alamasın).
    if (response.cost > 0 && !this.canAfford(response.cost)) return false

    const out = this.rivalEventOutcome(eventId, responseId)!
    if (out.reputationDamage > 0) {
      this.reputation = Math.max(0, this.reputation - out.reputationDamage)
    }
    if (out.moneyDamage > 0) {
      this.debitMoney(out.moneyDamage, { source: 'expense', metadata: { kind: 'rival_damage' } })
    }
    if (response.cost > 0) {
      this.debitMoney(response.cost, { source: 'expense', metadata: { kind: 'rival_response', response: responseId } })
    }
    if (out.reputationDelta !== 0) {
      this.reputation = Math.max(0, Math.min(100, this.reputation + out.reputationDelta))
    }
    const rival = this.rivals.find((r) => r.id === ev.rivalId)
    if (rival) {
      if (responseId === 'buy_out') rival.relation = 'merged'
      // −100 tabanına kenetle: diğer tüm yollar kenetliyor, burası kenetlemeyince
      // tutum −120/−140'a inip gösterge %0'da takılıyordu.
      else if (responseId === 'price_war' || responseId === 'legal') rival.attitude = Math.max(-100, Math.min(0, rival.attitude - 20))
      else if (responseId === 'alliance') rival.attitude = Math.min(100, rival.attitude + 30)
    }
    this.applyCityEventResponse(ev, responseId)
    this.activeRivalEvents = this.activeRivalEvents.filter((e) => e.id !== eventId)
    this.addGazette(fmt('gz_rival_resolved', { headline: ev.headline }), 'player')
    return true
  }

  /** İflas etmiş rakibi satın alma maliyeti. Infinity → satın alınamaz. */
  bankruptRivalAcquireCost(rivalId: string): number {
    const rv = this.rivals.find((r) => r.id === rivalId)
    if (!rv || rv.relation !== 'bankrupt') return Infinity
    return Math.max(50_000, Math.floor(rv.netWorth * 0.4))
  }

  /** Rakip satın alınabilir mi? (iflas durumunda ve para yeterliyse) */
  canAcquireBankruptRival(rivalId: string): boolean {
    return this.money >= this.bankruptRivalAcquireCost(rivalId)
  }

  /**
   * İflas etmiş rakibin varlıklarını satın al. Eski HUD'daki inline `rival-acquire`
   * mutasyonunun birebir, test edilebilir GameState karşılığı (guard + maliyet +
   * sonuç aynı). UI yalnız bu metodu çağırır; etki burada uygulanır.
   */
  acquireBankruptRival(rivalId: string): boolean {
    const rv = this.rivals.find((r) => r.id === rivalId)
    if (!rv || rv.relation !== 'bankrupt') return false
    const cost = this.bankruptRivalAcquireCost(rivalId)
    if (!this.canAfford(cost)) return false
    this.spendMoney(cost, 'rival_acquire') // money_changed emit eder
    this.reputation = Math.min(100, this.reputation + 10)
    rv.relation = 'merged'
    this.emit({ type: 'reputation_changed', reputation: this.reputation, delta: 10 })
    return true
  }

  private maybeSpawnChildCrisis(): void {
    if (this.dynasty.children.length === 0) return
    if (Math.random() > 0.06) return
    const eligible = this.dynasty.children.filter(
      (c) => c.educationXp >= 35 && !this.childCrises.some((x) => x.childId === c.id),
    )
    if (eligible.length === 0) return
    const child = eligible[Math.floor(Math.random() * eligible.length)]!
    const typeMap: Record<string, 'gambler' | 'illegal' | 'scandal'> = {
      gambler: 'gambler',
      illegal: 'illegal',
      scandal: 'scandal',
      low: 'gambler',
    }
    const type = typeMap[child.riskProfile] ?? 'gambler'
    this.childCrises.push({ childId: child.id, type })
    this.baronLifeChildCrises++
    const messages = {
      gambler: fmt('gz_child_crisis_gambler', { name: child.name }),
      illegal: fmt('gz_child_crisis_illegal', { name: child.name }),
      scandal: fmt('gz_child_crisis_scandal', { name: child.name }),
    }
    this.recordChronicle('crisis', '⚠️', messages[type])
    this.addGazette(`⚠️ ${messages[type]}`, 'crisis') // SHELL-07: oyuncu görebilsin
    this.emit({ type: 'child_crisis', childName: child.name, crisisType: type, message: messages[type] })
  }

  /** Salt-okunur (TAPS2-06): çocuğun krizi var mı ve müdahale bedeli. */
  childCrisisInfo(childId: string): { active: boolean; type: 'gambler' | 'illegal' | 'scandal' | null; resolveCost: number; affordable: boolean } {
    const c = this.childCrises.find((x) => x.childId === childId)
    const cost = Math.max(2000, Math.floor(this.incomePerDay() * 3))
    return { active: !!c, type: c?.type ?? null, resolveCost: c ? cost : 0, affordable: !!c && this.money >= cost }
  }

  /** Çocuğun krizine ücretli müdahale (danışmanlık/avukat): krizi bitirir, mutluluğu artırır. */
  resolveChildCrisis(childId: string): boolean {
    const info = this.childCrisisInfo(childId)
    if (!info.active || !info.affordable) return false
    const child = this.dynasty.children.find((c) => c.id === childId)
    if (!child) return false
    this.debitMoney(info.resolveCost, { source: 'expense', metadata: { kind: 'child_crisis_resolve', child: child.name } })
    this.childCrises = this.childCrises.filter((c) => c.childId !== childId)
    child.happiness = Math.min(100, (child.happiness ?? 60) + 10)
    this.recordChronicle('dynasty', '✅', `${child.name} krizden çıktı (müdahale)`)
    this.emit({ type: 'dynasty_update', kind: 'child_crisis_resolved', name: child.name })
    this.emit({ type: 'money_changed' })
    return true
  }

  private tickChildCrises(): void {
    if (this.childCrises.length === 0) return
    for (const crisis of this.childCrises) {
      const child = this.dynasty.children.find((c) => c.id === crisis.childId)
      if (!child) continue
      if (crisis.type === 'gambler' && this.money > 100) {
        const drain = Math.floor(Math.min(this.money * 0.008, this.incomePerDay() * 0.15))
        this.debitMoney(drain, { source: 'expense', metadata: { kind: 'child_gambling', child: child.name } })
      } else if (crisis.type === 'illegal') {
        this.illegalHeat = Math.min(100, this.illegalHeat + 2)
        this.emit({ type: 'illegal_heat', heat: this.illegalHeat })
      } else if (crisis.type === 'scandal') {
        this.addReputation(reputationFromScandal())
      }
      if (Math.random() < 0.12) {
        this.childCrises = this.childCrises.filter((c) => c.childId !== crisis.childId)
        this.recordChronicle('dynasty', '✅', `${child.name} krizden çıktı`)
      }
    }
  }

  /** Rakibe karşı lobi bedeli (UI ve rivalLobby aynı sayıyı kullanır). */
  rivalLobbyCost(rivalId?: string): number {
    const global = hasMechanic(this.victoryMechanics, 'global_lobby')
    const base = Math.max(5000, this.incomePerDay() * (global ? 0.14 : 0.2) * (1 - (this.activeHeirRole()?.lobbiCostDiscount ?? 0)))
    // TAPS2-18: küçük bir rakibe karşı lobi, rakibin net değerinin çok üstünde tutara mal olmasın.
    const rival = rivalId ? rivalById(this.rivals, rivalId) : undefined
    if (!rival) return base
    return Math.min(base, Math.max(5000, Math.floor(rival.netWorth * 0.1)))
  }

  /** Rakiple işbirliği bedeli (UI ve rivalCooperate aynı sayıyı kullanır). */
  rivalCooperateCost(_rivalId?: string): number {
    return Math.max(3000, this.incomePerDay() * 0.1)
  }

  /**
   * RIV-01: rakip fiyatları her oyun gününde değişir (net değer ve gelir). Arayüz etiketinde gösterilen tutar
   * `quotedCost` olarak verilirse, güncel fiyat farklıysa İŞLEM YAPILMAZ (false). Böylece etiket ile
   * düşülen tutar asla ayrışmaz; arayüz yeniden okuyup tekrar sormalıdır. Verilmezse güncel fiyat kullanılır.
   */
  private quoteMatches(quotedCost: number | undefined, current: number): boolean {
    return quotedCost === undefined || quotedCost === current
  }

  rivalLobby(rivalId: string, quotedCost?: number): boolean {
    const rival = rivalById(this.rivals, rivalId)
    if (!rival || rival.relation === 'merged') return false
    const global = hasMechanic(this.victoryMechanics, 'global_lobby')
    const cost = this.rivalLobbyCost(rivalId)
    if (!this.quoteMatches(quotedCost, cost)) return false
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'rival_lobby' } })
    const before = this.sharesOfRivalCities(rivalId)
    lobbyAgainstRival(rival, cost, global)
    for (const meta of this.citiesWithRival(rivalId)) this.setPresence(meta.id, rivalId, presenceMod(this.cities, meta.id, rivalId) - this.rivalLobbyPresenceDrop())
    this.logRivalEffect('lobby', rivalId, before)
    this.addReputation(reputationFromLobby())
    this.recordChronicle('rival', '🏛️', `${rival.name}'a karşı lobi yaptın`)
    this.emit({ type: 'money_changed' })
    return true
  }

  rivalCooperate(rivalId: string, quotedCost?: number): boolean {
    const rival = rivalById(this.rivals, rivalId)
    if (!rival || rival.relation === 'merged') return false
    const cost = this.rivalCooperateCost(rivalId)
    if (!this.quoteMatches(quotedCost, cost)) return false
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'rival_cooperate' } })
    const before = this.sharesOfRivalCities(rivalId)
    cooperateWithRival(rival)
    for (const meta of this.citiesWithRival(rivalId)) this.setPresence(meta.id, rivalId, presenceMod(this.cities, meta.id, rivalId) - COOP_PRESENCE_DROP)
    this.bumpCityVer()
    this.logRivalEffect('coop', rivalId, before)
    this.addReputation(reputationFromLobby() * 2)
    this.recordChronicle('rival', '🤝', `${rival.name} ile işbirliği anlaşması`)
    this.emit({ type: 'money_changed' })
    return true
  }

  rivalMerge(rivalId: string, quotedCost?: number): boolean {
    const rival = rivalById(this.rivals, rivalId)
    if (!rival || rival.relation === 'merged') return false
    const cost = mergeRivalCost(rival)
    if (!this.quoteMatches(quotedCost, cost)) return false
    if (!this.canAfford(cost)) return false
    const before = this.sharesOfRivalCities(rivalId)
    if (!mergeRival(rival)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'rival_merge' } })
    this.bumpCityVer()
    this.logRivalEffect('merge', rivalId, before)
    this.addReputation(5)
    this.recordChronicle('rival', '🛒', `${rival.name} satın alındı — merger tamamlandı`)
    this.emit({ type: 'money_changed' })
    return true
  }

  skylineTierCount(): number {
    return this.ownedBusinessTiers() + this.legacyMonuments.length
  }

  ownedProducerIds(): string[] {
    return PRODUCERS.filter((p) => (this.producers[p.id] ?? 0) > 0).map((p) => p.id)
  }

  skylineWorldStageId(): WorldStageId {
    return currentWorldStage(this.financeNetWorth()).id
  }

  addGazette(headline: string, category: GazetteCategory): void {
    const day = gameDay(this.gameTimeMs)
    this.gazetteEntries = pushGazette(this.gazetteEntries, headline, day, category)
    this.emit({ type: 'gazette_headline', headline, category })
  }

  latestGazetteHeadlines(limit = 5): GazetteEntry[] {
    return this.gazetteEntries.slice(0, limit)
  }

  refreshPlayerTitle(): PlayerTitleDef {
    let illegalTypes = 0
    for (const p of PRODUCERS) {
      if (p.illegal && (this.producers[p.id] ?? 0) > 0) illegalTypes++
    }
    const title = computePlayerTitle({
      reputation: this.reputation,
      illegalHeat: this.illegalHeat,
      illegalTypesOwned: illegalTypes,
      politicsLevel: this.empire.politics.level,
      bankruptcyCount: this.bankruptcyCount,
      totalRaidsCaught: this.totalRaidsCaught,
      lifetimeTotalEarned: this.lifetimeTotalEarned,
    })
    if (title.id !== this.playerTitleId) {
      this.playerTitleId = title.id
      this.emit({ type: 'player_title', title })
    }
    return title
  }

  playerTitle(): PlayerTitleDef {
    return computePlayerTitle({
      reputation: this.reputation,
      illegalHeat: this.illegalHeat,
      illegalTypesOwned: PRODUCERS.filter((p) => p.illegal && (this.producers[p.id] ?? 0) > 0).length,
      politicsLevel: this.empire.politics.level,
      bankruptcyCount: this.bankruptcyCount,
      totalRaidsCaught: this.totalRaidsCaught,
      lifetimeTotalEarned: this.lifetimeTotalEarned,
    })
  }

  private tickMetaSystems(): void {
    if (!this.isMetaSystemsReady()) {
      this.tickCommodities()
      this.tickUndoExpiry()
      return
    }
    const day = gameDay(this.gameTimeMs)
    this.tickCalendarEvents()
    this.tickLifestyle(day)
    this.tickHealth(day)
    this.tickDiseases(day)
    this.tickPets(day)
    this.tickSiblings(day)
    this.tickFame(day)
    this.tickSpouseSatisfaction(day)
    this.tickAnnualSummary(day)
    this.tickAgeMilestones(day)
    this.tickHobby(day)
    this.tickFriendshipsDaily(day)
    this.tickMentorEnemy(day)
    this.checkFirmsUnlock()
    this.tickLifeEvents(day)
    this.tickInsurance(day)
    this.tickCommodities()
    this.tickInvestmentOffers(day)
    this.tickPendingInvestments(day)
    this.maybeSpawnCrisis(day)
    this.tickCrisisExpiry()
    this.tickTorpilGifts(day)
    this.maybeNaturalDisaster(day)
    this.tickUndoExpiry()
    if (day % 7 === 0 && day !== this.advisorTipDay) {
      this.advisorTipDay = day
      this.advisorTip = rollAdvisorTip(this.stock.marketFear, day)
      // Weekly income summary headline
      const weeklyIncome = formatMoney(this.incomePerDay() * 7)
      const topProducer = PRODUCERS
        .filter((p) => (this.producers[p.id] ?? 0) > 0)
        .sort((a, b) => this.producerIncome(b) - this.producerIncome(a))[0]
      const topName = topProducer ? producerName(topProducer) : null
      const who = this.playerName.trim() || 'Baron'
      const weeklyHeadline = topName
        ? fmt('gz_weekly_summary_top', { who, income: weeklyIncome, sector: topName })
        : fmt('gz_weekly_summary', { who, income: weeklyIncome })
      this.addGazette(weeklyHeadline, 'player')
      // Rotating market & politics headlines for variety
      if (day % 14 === 0) {
        this.addGazette(headlineMarketRandom(this.playerName, this.financeNetWorth()), 'market')
      } else if (day % 14 === 7) {
        this.addGazette(headlinePoliticsRandom(this.playerName), 'politics')
      }
    }
    if (day % 30 === 0 && day > 0) {
      const rival = this.rivals.find((r) => r.relation !== 'merged')
      const amt = formatMoney(this.incomePerDay() * 30)
      this.addGazette(
        headlineMonthlyIncome(this.playerName, amt, rival?.name),
        'player',
      )
    }
  }

  private lastLifestyleTickDay = 0
  private tickLifestyle(day: number): void {
    if (day === this.lastLifestyleTickDay) return
    this.lastLifestyleTickDay = day
    const ls = this.lifestyle
    const activeBiz = Object.values(this.producers).filter((c) => c > 0).length
    const delta = dailyStressDelta(ls, activeBiz, this.illegalHeat, day)
    const roomStressReduction = homeRoomDailyStressReduction(ls)
    this.addStress(delta - roomStressReduction)
    if (ls.stress >= 80) {
      ls.burnoutDays = Math.min(BURNOUT_DAYS_CAP, ls.burnoutDays + 1)
    } else {
      // ENG-02: tükenmişlik stres 80'in altına inince hızlı (2/gün) çözülür.
      ls.burnoutDays = Math.max(0, ls.burnoutDays - 2)
    }
    if (day % 30 === 0 && day > 0) {
      const expense = Math.round(lifestyleMonthlyExpense(ls) * this.profileExpenseMult)
      if (expense > 0 && this.money >= expense) {
        this.debitMoney(expense, { source: 'expense', metadata: { kind: 'lifestyle_monthly' } })
        this.emit({ type: 'money_changed' })
      } else if (expense > 0) {
        // H3-06: nakit yetmeyen aylık gider artık SESSİZCE atlanmaz — olay + gazete.
        this.addGazette(fmt('gz_monthly_skipped', { what: requiredDomainText('settle_lifestyle_monthly'), amount: formatMoney(expense) }), 'crisis')
        this.emit({ type: 'monthly_bill_skipped', kind: 'lifestyle', due: expense, paid: 0 })
      }
      const rentalInc = lifestyleRentalIncome(ls)
      if (rentalInc > 0) {
        // Kira gerçek kazançtır → totalEarned'i artırır (P1 sınıflandırması).
        this.creditMoney(rentalInc, { source: 'rental_income', countsAsEarned: true })
        this.emit({ type: 'money_changed' })
      }
      // Luxury lifestyle draws media attention when heat is elevated
      const luxuryResidences = ['rezidans', 'villa', 'yali', 'saray', 'ada']
      const luxuryLevel = luxuryResidences.indexOf(ls.residence)
      if (this.illegalHeat > 30 && luxuryLevel >= 3) {
        const mediaRisk = (this.illegalHeat - 30) / 200  // 0-0.35 range
        if (Math.random() < mediaRisk) {
          this.reputation = Math.max(0, this.reputation - 2)
          this.addGazette(requiredDomainText('gz_luxury_media'), 'crisis')
        }
      }
    }
  }

  private lastHealthTickDay = 0
  private tickHealth(day: number): void {
    if (day === this.lastHealthTickDay) return
    this.lastHealthTickDay = day
    const age = this.playerAge() // H3-03: tek yaş kaynağı (hayat zamanı)
    const delta = dailyHealthDelta(age, this.lifestyle.stress, this.health)
    const gymBonus = hasHomeRoom(this.lifestyle, 'gym') ? 3 : 0
    const diseaseDmg = diseasesDailyDamage(this.diseases)
    // ENG-02: stres/yaş kaynaklı düşüş sağlığı HEALTH_STRESS_FLOOR altına indirmez; yalnız hastalık indirir.
    const natural = delta + gymBonus
    const afterNatural = natural < 0
      ? Math.max(Math.min(this.health.health, HEALTH_STRESS_FLOOR), this.health.health + natural)
      : this.health.health + natural
    this.health.health = Math.max(0, Math.min(100, afterNatural - diseaseDmg))
    if (this.health.exerciseDaysActive > 0) {
      this.health.exerciseDaysActive--
    }
    this.emit({ type: 'health_changed', health: this.health.health })
  }

  private tickDiseases(day: number): void {
    if (day === this.lastDiseaseTickDay) return
    this.lastDiseaseTickDay = day
    const age = this.playerAge()
    const diagChance = dailyDiagnosisChance(age, this.health.health)
    const eligible = eligibleDiseases(age, this.diseases)
    if (eligible.length > 0) {
      const totalBaseChance = eligible.reduce((s, d) => s + d.baseChance, 0)
      if (Math.random() < totalBaseChance * diagChance) {
        const picked = pickRandomDisease(eligible)
        if (picked) {
          this.diseases.push({ id: picked.id, diagnosedDay: day })
          this.emit({ type: 'disease_diagnosed', diseaseId: picked.id, name: picked.name, emoji: picked.emoji })
        }
      }
    }
  }

  private lastPetTickDay = 0
  private tickPets(day: number): void {
    if (day === this.lastPetTickDay) return
    this.lastPetTickDay = day
    if (!this.lifestyle.ownedPets || this.lifestyle.ownedPets.length === 0) return
    const died = expirePets(this.lifestyle, day)
    for (const petId of died) {
      const pet = PETS.find((p) => p.id === petId)
      this.emit({ type: 'pet_died', petId, petName: pet?.name ?? petId, petEmoji: pet?.emoji ?? '🐾' })
    }
  }

  private lastFameTickDay = 0
  private tickFame(day: number): void {
    if (day === this.lastFameTickDay) return
    this.lastFameTickDay = day
    if (!this.fameState.isActive) return
    const prevLevel = Math.floor(this.fameState.fameLevel)
    tickFameDecay(this.fameState)
    const newLevel = Math.floor(this.fameState.fameLevel)
    if (newLevel !== prevLevel) {
      this.emit({ type: 'fame_changed', fameLevel: newLevel, label: '' })
    }
    const income = fameDailyIncome(this.fameState)
    if (income > 0) {
      this.fameState.totalEarned += income
      this.creditMoney(income, { source: 'fame_income', countsAsEarned: false })
    }
  }

  private tickSiblings(day: number): void {
    const year = Math.floor(day / 365)
    if (year === this.lastSiblingTickYear) return
    this.lastSiblingTickYear = year
    const died = tickSiblingYear(this.siblings)
    if (died) {
      const inheritance = siblingInheritance(died)
      if (inheritance > 0) this.creditMoney(inheritance, { source: 'inheritance', countsAsEarned: false, metadata: { kind: 'sibling' } })
      this.emit({ type: 'sibling_died', siblingName: died.name, inheritance })
    }
  }

  private lastSpouseTickDay = 0
  private tickSpouseSatisfaction(day: number): void {
    if (day === this.lastSpouseTickDay) return
    this.lastSpouseTickDay = day
    if (!this.dynasty.spouseId) return
    // Slow decay; high stress accelerates
    let decay = 0.05
    if (this.lifestyle.stress >= 60) decay += 0.1
    this.dynasty.spouseSatisfaction = Math.max(0, (this.dynasty.spouseSatisfaction ?? 70) - decay)
    // Children happiness slow decay
    for (const c of this.dynasty.children) {
      c.happiness = Math.max(0, (c.happiness ?? 60) - 0.03)
    }
    // Marriage crisis trigger
    const sat = this.dynasty.spouseSatisfaction ?? 70
    const lastCrisis = this.dynasty.lastMarriageCrisisDay ?? 0
    if (sat < 30 && day - lastCrisis > 60) {
      this.dynasty.lastMarriageCrisisDay = day
      this.pendingDecisions = this.pendingDecisions.filter(d => d.type !== 'marriage_crisis')
      this.pendingDecisions.push({ type: 'marriage_crisis', spouseId: this.dynasty.spouseId! })
      this.emit({ type: 'marriage_crisis' })
    }
  }

  private lastAnnualSummaryDay = 0
  private tickAnnualSummary(day: number): void {
    if (day === this.lastAnnualSummaryDay) return
    this.lastAnnualSummaryDay = day
    const currentYear = Math.floor(day / 365)
    if (currentYear > 0 && currentYear !== this.lastAnnualSummaryYear) {
      this.lastAnnualSummaryYear = currentYear
      const playerAge = this.playerAge() // H3-03
      const summaryEvent = {
        type: 'annual_summary' as const,
        year: currentYear,
        playerAge,
        totalEarned: this.totalEarned,
        businessCount: Object.values(this.producers).filter((c) => c > 0).length,
        incomePerDay: this.incomePerDay(),
      }
      this.pendingDecisions = this.pendingDecisions.filter(d => d.type !== 'annual_summary')
      this.pendingDecisions.push(summaryEvent)
      this.emit(summaryEvent)
    }
  }

  private lastAgeMilestoneTickDay = 0
  private tickAgeMilestones(day: number): void {
    if (day === this.lastAgeMilestoneTickDay) return
    this.lastAgeMilestoneTickDay = day
    const age = this.playerAge()
    const milestones = [30, 40, 50, 60, 70]
    for (const milestone of milestones) {
      if (age >= milestone && !this.ageMilestonesShown.includes(milestone)) {
        this.ageMilestonesShown.push(milestone)
        const msEvent = { type: 'age_milestone' as const, age: milestone, question: requiredDomainText(`milestone_${milestone}_question`) }
        this.pendingDecisions = this.pendingDecisions.filter(d => d.type !== 'age_milestone')
        this.pendingDecisions.push(msEvent)
        this.emit(msEvent)
        break // Bir seferinde biri
      }
    }
  }

  private lastHobbyTickDay = 0
  private tickHobby(day: number): void {
    if (day === this.lastHobbyTickDay) return
    this.lastHobbyTickDay = day
    if (day % 30 === 0 && day > 0 && this.hobby.hobbyId) {
      const cost = hobbyMonthlyCost(this.hobby)
      // Aylık ücret ödenemezse bonus rampası ilerlemez (eskiden bedavaya ilerliyordu).
      if (cost > 0 && this.money >= cost) {
        this.debitMoney(cost, { source: 'expense', metadata: { kind: 'hobby' } })
        tickHobbyMonth(this.hobby)
      } else if (cost <= 0) {
        tickHobbyMonth(this.hobby)
      } else {
        this.addGazette(fmt('gz_monthly_skipped', { what: requiredDomainText('settle_hobby_monthly'), amount: formatMoney(cost) }), 'crisis')
        this.emit({ type: 'monthly_bill_skipped', kind: 'hobby', due: cost, paid: 0 })
      }
    }
  }

  setEducation(id: EducationId): void {
    if (this.education !== null) return // Sadece bir kez seçilebilir
    this.education = id
    const def = EDUCATIONS.find((e) => e.id === id)
    if (!def) return
    // Başlangıç parası çarpanı uygula
    const eduBefore = this.money
    this.money = Math.floor(this.money * def.startingMoneyMult)
    if (this.money !== eduBefore) this.recordMoneyTx(Math.abs(this.money - eduBefore), this.money > eduBefore ? 'credit' : 'debit', 'misc', false, { kind: 'education' })
    // Başlangıç prestij bonusu
    if (def.startPrestige > 0) {
      this.prestigePoints += def.startPrestige
      this.lifetimePrestige += def.startPrestige
    }
    this.emit({ type: 'money_changed' })
  }

  setHobby(id: HobbyId): void {
    this.hobby.hobbyId = id
    this.hobby.monthsActive = 0
    this.hobby.bonusActive = false
  }

  socialStatusScore(): number {
    const wealth = Math.log10(Math.max(1, this.financeNetWorth())) * 10
    const rep = Math.max(0, this.reputation)
    const politics = { none: 0, muhtar: 5, belediye: 15, milletvekili: 25, bakan: 40, cumhurbaskan: 60 }
    const politicsScore = politics[this.empire.politics.level] ?? 0
    const familyHealth = Math.round((this.dynasty.spouseSatisfaction ?? 70) / 10)
    return Math.floor(wealth + rep + politicsScore + familyHealth)
  }

  socialStatusTitle(): { title: string; emoji: string } {
    const score = this.socialStatusScore()
    if (score >= 200) return { title: 'Efsanevi Baron', emoji: '🌟' }
    if (score >= 150) return { title: 'Tanınan Figür', emoji: '👑' }
    if (score >= 100) return { title: 'İş Dünyasının Yıldızı', emoji: '⭐' }
    if (score >= 70) return { title: 'Saygın Girişimci', emoji: '💼' }
    if (score >= 40) return { title: 'Yerel Tanınan', emoji: '🤝' }
    return { title: 'Sıradan Yatırımcı', emoji: '📈' }
  }

  private lastFriendshipTickDay = 0
  private tickFriendshipsDaily(day: number): void {
    if (day === this.lastFriendshipTickDay) return
    this.lastFriendshipTickDay = day
    tickFriendships(this.friendships, day)
    // Auto-unlock friends when totalEarned reaches threshold
    const newFriends = availableToUnlockFriends(this.friendships, this.totalEarned)
    for (const def of newFriends) {
      const name = randomFriendName(def.id)
      addFriend(this.friendships, def.id, name, day)
      this.emit({ type: 'friend_unlocked', friendName: name, typeLabel: def.name })
    }
    // Monthly: reputation from neighborhood friendship
    if (day % 30 === 0 && day > 0) {
      const repGain = friendshipReputationMonthly(this.friendships)
      if (repGain > 0) this.addReputation(repGain)
    }
    // Daily stress reduction from school friend
    const stressDelta = friendshipStressDaily(this.friendships)
    if (stressDelta !== 0) {
      this.addStress(stressDelta)
    }
  }

  private lastMentorTickDay = 0
  private tickMentorEnemy(day: number): void {
    if (day === this.lastMentorTickDay) return
    this.lastMentorTickDay = day
    // Assign mentor at day 3 if not yet assigned
    if (!this.mentorEnemy.mentorId && day >= 3) {
      this.mentorEnemy.mentorId = assignRandomMentor()
      this.mentorEnemy.mentorUnlockedDay = day
    }
    // H1-09: düşman, sayfada ilan edilen rakip kapısıyla (>=4 işletme ve günlük gelir eşiği) AYNI kapıdan geçer.
    // Kapı açılmadan atanmış (eski kayıt) ve henüz "silahlanmamış" düşman geri çekilir: 1–2 firmalı oyuncuya
    // "rakipler seni rahatsız etmez" denirken gelir cezası uygulanmaz.
    const gateOpen = this.rivalEventsUnlocked()
    const me = this.mentorEnemy
    if (me.enemyId && !me.enemyResolved && !me.enemyArmed && !gateOpen) {
      me.enemyId = null
      me.enemyActiveDay = 0
    }
    if (!me.enemyId && this.totalEarned >= 10_000 && gateOpen) {
      me.enemyId = assignRandomEnemy()
      me.enemyActiveDay = day
      me.enemyArmed = true
      this.emitEnemyAppeared()
    } else if (me.enemyId && !me.enemyArmed && gateOpen) {
      me.enemyArmed = true
    }
    // Check mentor quests
    const completable = checkMentorQuests(this.mentorEnemy, {
      totalEarned: this.totalEarned,
      ipoCount: this.ipoCount,
      reputation: this.reputation,
      businessCount: Object.keys(this.producers).filter((id) => (this.producers[id] ?? 0) > 0).length,
    })
    for (const quest of completable) {
      const reward = completeMentorQuest(this.mentorEnemy, quest.id)
      if (reward) {
        this.emit({ type: 'mentor_quest_completed', questLabel: this.mentorEnemy.mentorId ? mentorQuestLabel(this.mentorEnemy.mentorId, quest) : quest.label, rewardLabel: reward })
      }
    }
  }

  private emitEnemyAppeared(): void {
    if (!this.mentorEnemy.enemyId) return
    // Import is synchronous (already loaded), just use the pre-imported function
    const def = enemyDef(this.mentorEnemy.enemyId)
    this.emit({ type: 'enemy_appeared', enemyName: enemyName(def), title: enemyTitle(def) })
  }

  /** Salt-okunur: bu arkadaşla bugün vakit geçirilebilir mi? */
  canSpendTimeWithFriend(typeId: FriendTypeId): boolean {
    const f = this.friendships.friends.find((x) => x.typeId === typeId)
    return !!f && f.lastTimeDay !== gameDay(this.gameTimeMs)
  }

  /** Salt-okunur: prestij ağacı düğümü satın alınabilir mi (puan + önkoşul)? */
  canBuyPrestigeTreeNode(nodeId: string): boolean {
    const node = PRESTIGE_TREE_NODES.find((n) => n.id === nodeId)
    return !!node && canBuyNode(this.prestigeTree, node, this.prestigePoints)
  }

  /** Salt-okunur: yeraltı ağacı düğümünün bir sonraki seviye bedeli (maks. seviyedeyse null). */
  undergroundTreeNodeCost(nodeId: string): number | null {
    const node = treeNodeDef(nodeId)
    if (!node) return null
    const level = this.undergroundTree[nodeId] ?? 0
    return level >= node.maxLevel ? null : treeNodeCost(node, level)
  }

  spendTimeWithFriend(typeId: FriendTypeId): void {
    const gain = spendTimeWithFriend(this.friendships, typeId, gameDay(this.gameTimeMs))
    if (gain > 0) {
      this.emit({ type: 'dynasty_update', kind: 'friend_time', name: typeId })
    }
  }

  sendMoneyToFriend(typeId: FriendTypeId): boolean {
    if (this.money < FRIEND_SEND_MONEY_COST) return false
    const gain = sendMoneyToFriend(this.friendships, typeId, gameDay(this.gameTimeMs))
    if (gain > 0) {
      this.debitMoney(FRIEND_SEND_MONEY_COST, { source: 'expense', metadata: { kind: 'friend_gift' } })
      this.emit({ type: 'money_changed' })
      this.emit({ type: 'dynasty_update', kind: 'friend_money', name: typeId })
    }
    return gain > 0
  }

  toggleDynastyLegacyItem(itemId: DynastyLegacyItemId): void {
    toggleLegacyItem(this.dynasty, itemId)
    this.emit({ type: 'legacy_selected', items: this.dynasty.legacyItems ?? [] })
  }

  buyHomeRoom(roomId: HomeRoomId): boolean {
    const roomDef = HOME_ROOMS.find((r) => r.id === roomId)
    if (!roomDef) return false
    if (hasHomeRoom(this.lifestyle, roomId)) return false
    if (!this.canAfford(roomDef.cost)) return false
    this.spendMoney(roomDef.cost, 'home_room')
    if (!this.lifestyle.homeRooms) this.lifestyle.homeRooms = []
    this.lifestyle.homeRooms.push(roomId)
    this.emit({ type: 'money_changed' })
    this.addGazette(fmt('gz_room_added', { emoji: roomDef.emoji, room: roomDef.name, bonus: roomDef.bonusLabel }), 'player')
    return true
  }

  /**
   * Salt-okunur: bu gezi şu an aktif bir gezi bonusunu değiştirir mi? UI onay metninde uyarı gösterebilir.
   */
  travelReplacesActiveBonus(destinationId: TravelDestinationId): { replaces: boolean; type: string | null; daysLeft: number } {
    const def = travelDestinationDef(destinationId)
    const day = gameDay(this.gameTimeMs)
    const daysLeft = Math.max(0, this.travel.travelBonusUntilDay - day)
    const active = !!this.travel.travelBonusType && daysLeft > 0
    return { replaces: !!def && def.bonusDurationDays > 0 && active, type: active ? this.travel.travelBonusType : null, daysLeft }
  }

  goTravel(destinationId: TravelDestinationId): boolean {
    const def = travelDestinationDef(destinationId)
    if (!def || this.totalEarned < def.unlockAt) return false
    if (!this.canAfford(def.cost)) return false
    this.spendMoney(def.cost, 'travel')
    const day = gameDay(this.gameTimeMs)
    // Apply stress reduction via lifestyle
    this.relieveStress(def.stressReduction)
    // Apply income penalty (reuse vacation system)
    // TAPS2-12: devam eden tatil süresini KISALTMA (ör. 8 → 4); uzun olan kazanır.
    this.lifestyle.vacationActiveUntilDay = Math.max(this.lifestyle.vacationActiveUntilDay, day + def.incomePenaltyDays)
    // Apply bonus
    this.travel.lastDestinationId = destinationId
    this.travel.totalTrips++
    if (def.bonusDurationDays > 0) {
      this.travel.travelBonusUntilDay = day + def.bonusDurationDays
      this.travel.travelBonusType = def.bonusType
      this.travel.travelBonusValue = def.bonusValue
    }
    // (Bonussuz gezi, süren bir gezi bonusunu SİLMEZ — TAPS2-12.)
    // Reputation bonus (flat)
    if (def.bonusType === 'reputation') {
      this.addReputation(def.bonusValue)
    }
    // Health improvement
    const healthGain = Math.floor(def.stressReduction * 0.3)
    this.health.health = Math.min(100, this.health.health + healthGain)
    this.emit({ type: 'health_changed', health: this.health.health })
    this.emit({ type: 'money_changed' })
    this.addGazette(fmt('gz_travel_trip', { dest: requiredDomainText(`travel_${def.id}_name`) }), 'player')
    return true
  }

  /**
   * Salt-okunur (TAPS2-05/ENG-06): düşmanı çözme seçenekleri, GERÇEK bedelleriyle. Bedel sabit tavanı
   * aşmaz ve günlük gelirle ölçeklenir (₺500/gün'lük oyuncuya ₺100K–₺500K sorulmaz).
   * `active` = çözülmemiş bir düşman var.
   */
  enemyResolveOptions(): { active: boolean; enemyId: string | null; incomePenaltyPct: number; lossPerDay: number; options: { method: string; cost: number; reputationDelta: number; affordable: boolean; days: number }[] } {
    // TEK KAYNAK (ENG2-01): her düşmanın kendi çözüm tablosu (MentorEnemy.ts) — UI'nın gösterdiği ile
    // resolveEnemy'nin tahsil ettiği aynı sayıdır. Bedel günlük gelirle ölçeklenir, tanım bedelini aşmaz.
    const id = this.mentorEnemy.enemyId
    const active = !!id && !this.mentorEnemy.enemyResolved
    const lossPerDay = active ? this.enemyDailyLoss() : 0
    const methods = id ? enemyDef(id).resolveMethods : []
    const options = methods.map((o) => {
      // H1-09: bedel, düşmanın verdiği zararın N günlüğü (N yöntemin ağırlığına göre 6–48 gün) — ₺10/gün'lük
      // zarar için ₺3K değil; tanım tavanını aşmaz. UI "≈ N günde kendini öder" satırını days'den yazar.
      const days = Math.max(6, Math.min(48, Math.round(o.moneyCost / 12_500)))
      const cost = Math.max(100, Math.min(o.moneyCost, Math.ceil(lossPerDay * days)))
      // Gösterilen geri dönüş = gerçek bedel / gerçek günlük zarar (tanım tavanı bedeli kıstığında 'days' yanıltırdı).
      const paybackDays = lossPerDay > 0 ? Math.max(1, Math.ceil(cost / lossPerDay)) : days
      return { method: o.method, cost, reputationDelta: o.reputationDelta, affordable: this.money >= cost, days: paybackDays }
    })
    return { active, enemyId: id ?? null, incomePenaltyPct: Math.round((1 - enemyIncomePenalty(this.mentorEnemy)) * 1000) / 10, lossPerDay, options }
  }

  /** Düşmanın şu an günlük gelirden aldığı pay (₺/gün): cezayı geçici kaldırıp motordan ölçülür. */
  enemyDailyLoss(): number {
    const m = this.mentorEnemy
    if (!m.enemyId || m.enemyResolved) return 0
    const i0 = this.incomePerDay()
    m.enemyResolved = true
    let i1 = i0
    try { i1 = this.incomePerDay() } finally { m.enemyResolved = false }
    return Math.max(0, i1 - i0)
  }

  resolveEnemy(method: string): boolean {
    if (!this.mentorEnemy.enemyId || this.mentorEnemy.enemyResolved) return false
    const opt = this.enemyResolveOptions().options.find((o) => o.method === method)
    if (!opt) return false
    const cost = opt.cost
    if (this.money < cost) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'resolve_enemy' } })
    this.mentorEnemy.enemyResolved = true
    this.addReputation(opt.reputationDelta)
    this.emit({ type: 'money_changed' })
    this.addGazette(fmt('gz_enemy_defeated', { method }), 'player')
    return true
  }

  private lastLifeEventTickDay = 0
  private tickLifeEvents(day: number): void {
    if (day === this.lastLifeEventTickDay) return
    this.lastLifeEventTickDay = day
    const pending = this.pendingConsequences.filter((c) => c.triggerGameDay <= day)
    for (const pc of pending) {
      const result = resolveConsequence(pc.consequenceId, pc.eventId)
      this.applyEventMoneyDelta(result.moneyDelta, 'consequence')
      if (result.reputationDelta !== 0) {
        const repDelta = result.reputationDelta < 0 && torpilMediaProtect(this.torpil)
          ? Math.ceil(result.reputationDelta * 0.5)
          : result.reputationDelta
        this.reputation = Math.max(0, Math.min(100, this.reputation + repDelta))
      }
      if (result.healthDelta) {
        this.health.health = Math.max(0, Math.min(100, this.health.health + result.healthDelta))
      }
      this.addGazette(result.headline, result.moneyDelta < 0 ? 'crisis' : 'player')
      this.emit({ type: 'life_event_consequence', headline: result.headline, moneyDelta: result.moneyDelta })
    }
    this.pendingConsequences = this.pendingConsequences.filter((c) => c.triggerGameDay > day)
    this.expireStaleLifeEvents(day)
    if (this.pendingConsequences.length === 0 && !this.hasUnresolvedLifeEvent()) {
      const ctx = this.lifeEventContext()
      for (const def of LIFE_EVENTS) {
        if (!lifeEventEligible(def.id, ctx)) continue
        if (shouldTriggerLifeEvent(this.lifeEvents, def, day, this.totalEarned, this.eventChoiceHistory)) {
          this.lifeEvents.push({ eventId: def.id, seenAtGameDay: day })
          this.emit({ type: 'life_event_triggered', eventDef: def })
          break
        }
      }
    }
  }

  /** H2-14: olay metinlerinin dayandığı oyuncu durumu. */
  lifeEventContext(): LifeEventContext {
    const ls = this.lifestyle
    return {
      hasFirm: Object.values(this.producers).some((n) => (n ?? 0) > 0),
      hasVehicle: ls.vehicle !== 'yuruyus' || ls.ownedVehicles.length > 0,
      ownsHome: ls.residence !== 'kira' && ls.ownedResidences.some((r) => !r.isRenting),
      married: !!this.dynasty.spouseName,
      hasKids: this.dynastyKids().length > 0,
      hasStocks: Object.values(this.stock.tickers).some((t) => t.shares > 0),
    }
  }

  /** Cevaplanmamış (ertelenmiş dahil) yaşam olayları: son görülme günü seçimden sonra olmayanlar. Türü başına en fazla bir tane. */
  unresolvedLifeEvents(): { eventId: LifeEventId; seenAtGameDay: number }[] {
    const latestSeen = new Map<string, number>()
    for (const e of this.lifeEvents) {
      if (e.seenAtGameDay > (latestSeen.get(e.eventId) ?? 0)) latestSeen.set(e.eventId, e.seenAtGameDay)
    }
    const latestChoice = new Map<string, number>()
    for (const r of this.eventChoiceHistory) {
      if (r.gameDay > (latestChoice.get(r.eventId) ?? -1)) latestChoice.set(r.eventId, r.gameDay)
    }
    const out: { eventId: LifeEventId; seenAtGameDay: number }[] = []
    for (const [eventId, seenDay] of latestSeen) {
      if ((latestChoice.get(eventId) ?? -1) < seenDay) out.push({ eventId: eventId as LifeEventId, seenAtGameDay: seenDay })
    }
    return out
  }

  hasUnresolvedLifeEvent(): boolean {
    return this.unresolvedLifeEvents().length > 0
  }

  /**
   * H2-14: ertelenen karar sonsuza dek geri dönüp yığılmasın — LIFE_EVENT_EXPIRE_DAYS sonra VARSAYILAN (en az
   * zararlı) seçimle kapanır; oyuncuya gazete + `life_event_expired` olayıyla söylenir.
   */
  private expireStaleLifeEvents(day: number): void {
    for (const u of this.unresolvedLifeEvents()) {
      if (day - u.seenAtGameDay < LIFE_EVENT_EXPIRE_DAYS) continue
      const def = LIFE_EVENTS.find((e) => e.id === u.eventId)
      if (!def) continue
      const choice = defaultLifeEventChoice(def)
      this.resolveLifeEventChoice(def.id, choice.id)
      const title = lifeEventTitle(def)
      const label = lifeChoiceLabel(def.id, choice)
      this.addGazette(fmt('gz_life_event_expired', { title, choice: label }), 'player')
      this.emit({ type: 'life_event_expired', eventId: def.id, title, choiceId: choice.id, choiceLabel: label })
    }
  }

  resolveLifeEventChoice(eventId: LifeEventId, choiceId: string): void {
    const def = LIFE_EVENTS.find((e) => e.id === eventId)
    if (!def) return
    const choice = def.choices.find((c) => c.id === choiceId)
    if (!choice) return
    // Record choice in history for chain events
    this.eventChoiceHistory.push({ eventId, choiceId, gameDay: gameDay(this.gameTimeMs) })
    // Alignment scoring based on choice
    this.scoreAlignment(eventId, choiceId)
    this.playerSkills.lifeEventsResolved++
    this.checkSkillUnlocks()
    this.applyEventMoneyDelta(choice.moneyDelta, 'choice')
    if (choice.reputationDelta !== 0) {
      const repDelta = choice.reputationDelta < 0 && torpilMediaProtect(this.torpil)
        ? Math.ceil(choice.reputationDelta * 0.5)
        : choice.reputationDelta
      this.reputation = Math.max(0, Math.min(100, this.reputation + repDelta))
    }
    if (choice.stressDelta !== 0) {
      const stressDelta = choice.stressDelta > 0
        ? choice.stressDelta * skillEventStressMult(this.playerSkills)
        : choice.stressDelta
      this.addStress(stressDelta)
    }
    if (choice.healthDelta) {
      this.health.health = Math.max(0, Math.min(100, this.health.health + choice.healthDelta))
    }
    if (choice.consequenceId && choice.consequenceDelayDays) {
      const currentDay = gameDay(this.gameTimeMs)
      this.pendingConsequences.push({
        id: `${eventId}_${choiceId}_${currentDay}`,
        triggerGameDay: currentDay + choice.consequenceDelayDays,
        eventId,
        choiceId,
        consequenceId: choice.consequenceId,
      })
    }
    // 2nd-layer risk outcome (dice roll applied immediately)
    if (choice.riskOutcome) {
      this.resolveRiskOutcome(choice.riskOutcome)
    }
    // Karma tracking
    this.applyChoiceKarma(choiceId)
  }

  private resolveRiskOutcome(risk: ChoiceRiskOutcome): void {
    const won = Math.random() < risk.winChance
    const moneyDelta = won ? risk.winMoneyDelta : risk.lossMoneyDelta
    const repDelta = won ? risk.winReputationDelta : risk.lossReputationDelta
    const headline = won ? risk.winHeadline : risk.lossHeadline
    this.applyEventMoneyDelta(moneyDelta, won ? 'risk_win' : 'risk_loss')
    if (repDelta !== 0) {
      this.reputation = Math.max(0, Math.min(100, this.reputation + repDelta))
    }
    this.emit({ type: 'life_event_risk_outcome', headline, won })
  }

  private applyChoiceKarma(choiceId: string): void {
    const positiveIds = ['police', 'protect_workers', 'donate_charity', 'report_corruption', 'turn_down', 'legal', 'help_friend', 'honest_answer', 'refuse', 'pay_fine', 'support', 'donate_big', 'donate_small', 'settle_lawsuit', 'skip_gambling']
    const negativeIds = ['bribe', 'keep', 'pay_protection', 'cover_up', 'bribe_fix', 'go_all_in', 'fire_workers', 'bribe_official']
    if (positiveIds.includes(choiceId)) this.karma = Math.min(100, this.karma + 3)
    else if (negativeIds.includes(choiceId)) this.karma = Math.max(-100, this.karma - 5)
  }

  treatDisease(id: DiseaseId): boolean {
    const def = diseaseDef(id)
    if (!this.canAfford(def.treatCost)) return false
    this.debitMoney(def.treatCost, { source: 'expense', metadata: { kind: 'treatment', id } })
    this.emit({ type: 'money_changed' })
    this.diseases = this.diseases.filter((d) => d.id !== id)
    this.emit({ type: 'disease_treated', diseaseId: id, name: diseaseName(def) })
    return true
  }

  visitSiblingById(id: string): boolean {
    const sibling = this.siblings.find((s) => s.id === id && s.isAlive)
    if (!sibling) return false
    if (!this.canAfford(VISIT_SIBLING_COST)) return false
    this.debitMoney(VISIT_SIBLING_COST, { source: 'expense', metadata: { kind: 'sibling_visit' } })
    this.emit({ type: 'money_changed' })
    doVisitSibling(sibling)
    return true
  }

  startFameCareer(type: FameCareerType): boolean {
    if (this.fameState.isActive) return false
    this.fameState = { ...createFameState(), careerType: type, isActive: true }
    return true
  }

  quitFameCareer(): void {
    this.fameState.isActive = false
  }

  doFameAction(actionId: string): boolean {
    const prevLevel = this.fameState.fameLevel
    const result = applyFameAction(this.fameState, actionId)
    if (!result) return false
    if (result.cost > 0 && !this.canAfford(result.cost)) {
      this.fameState.fameLevel = prevLevel
      return false
    }
    if (result.cost > 0) {
      this.debitMoney(result.cost, { source: 'expense', metadata: { kind: 'fame_action' } })
      this.emit({ type: 'money_changed' })
    }
    this.addStress(result.stressDelta)
    this.emit({ type: 'fame_action', careerName: this.fameState.careerType ?? '', fameDelta: this.fameState.fameLevel - prevLevel, newLevel: Math.floor(this.fameState.fameLevel) })
    return true
  }

  private scoreAlignment(eventId: string, choiceId: string): void {
    // Choices that clearly indicate a path give +2, ambiguous choices give +1
    const temizChoices = ['police', 'protect_workers', 'donate_charity', 'report_corruption', 'turn_down', 'legal', 'help_friend', 'honest_answer', 'refuse', 'pay_fine']
    const acımasızChoices = ['fire_workers', 'bribe_official', 'hostile_takeover', 'sue_rival', 'deny_raise', 'reject', 'harsh_discipline', 'press_charges']
    const gölgeChoices = ['keep', 'partner_mafia', 'bribe', 'smuggle', 'launder', 'accept_bribe', 'pay_protection', 'cover_up', 'fake_evidence', 'underground_deal']

    if (temizChoices.includes(choiceId)) this.characterAlignment.temiz += 2
    else if (acımasızChoices.includes(choiceId)) this.characterAlignment.acımasız += 2
    else if (gölgeChoices.includes(choiceId)) this.characterAlignment.gölge += 2
    // suppress unused param warning
    void eventId
  }

  characterPathLabel(): string {
    const { temiz, acımasız, gölge } = this.characterAlignment
    const total = temiz + acımasız + gölge
    if (total < 4) return 'Bilinmez'
    if (temiz >= acımasız && temiz >= gölge) return 'Temiz İş İnsanı'
    if (gölge >= acımasız) return 'Gölge Baron'
    return 'Acımasız CEO'
  }

  useAbility(id: string, cooldownMs: number): boolean {
    const until = this.abilityCooldowns[id] ?? 0
    if (Date.now() < until) return false
    this.abilityCooldowns[id] = Date.now() + cooldownMs
    return true
  }

  abilityRemainingMs(id: string): number {
    return Math.max(0, (this.abilityCooldowns[id] ?? 0) - Date.now())
  }

  checkSkillUnlocks(): void {
    const businessesOwned = Object.values(this.producers).reduce((s, c) => s + (c ?? 0), 0)
    const metrics = {
      businessesOwned,
      totalClicks: this.totalClicks,
      ipoCount: this.ipoCount,
      lifeEventsResolved: this.playerSkills.lifeEventsResolved,
      totalEarned: this.lifetimeTotalEarned,
    }
    const unlocked = newlyUnlockedSkills(this.playerSkills, metrics)
    for (const skill of unlocked) {
      this.playerSkills.unlocked.push(skill.id)
      this.emit({ type: 'skill_unlocked', skill })
      this.addGazette(fmt('gz_new_skill', { emoji: skill.emoji, skill: skillName(skill), desc: skillDesc(skill) }), 'player')
    }
  }

  setPersonality(id: PersonalityId): void {
    if (this.personality) return
    this.personality = id
    this.emit({ type: 'money_changed' })
  }

  // ---- Günlük Rutin ----
  getDailyRoutineActions(): { used: string[]; remaining: number; max: number } {
    const day = gameDay(this.gameTimeMs)
    if (day !== this.dailyRoutineDay) {
      this.dailyRoutineDay = day
      this.dailyRoutineUsed = []
    }
    const max = 3
    return { used: [...this.dailyRoutineUsed], remaining: Math.max(0, max - this.dailyRoutineUsed.length), max }
  }

  /**
   * Salt-okunur: günlük rutinin ETKİ önizlemesi — doDailyRoutine tam bunu uygular (ENG2-05).
   * stress: nominal azalma (−1); stressActual: mevcut stresle sınırlı gerçek azalma.
   */
  dailyRoutinePreview(action: DailyRoutineId): {
    action: DailyRoutineId
    available: boolean
    stress: number
    stressActual: number
    health: number
    money: number
    incomeBoostPct: number
    spouseSatisfaction: number
    childHappiness: number
  } {
    const fx = DAILY_ROUTINE_EFFECTS[action]
    const st = this.getDailyRoutineActions()
    const available = st.remaining > 0 && !st.used.includes(action)
    return {
      action,
      available,
      stress: -fx.stress,
      stressActual: -Math.min(fx.stress, this.stressValue),
      health: Math.min(fx.health, Math.max(0, 100 - this.health.health)),
      money: fx.networkIncomeShare > 0 ? Math.floor(this.incomePerDay() * fx.networkIncomeShare) : 0,
      incomeBoostPct: Math.round(fx.nextDayIncomeBoost * 100),
      spouseSatisfaction: this.dynasty.spouseId ? fx.spouseSatisfaction : 0,
      childHappiness: this.dynasty.children.length > 0 ? fx.childHappiness : 0,
    }
  }

  doDailyRoutine(action: DailyRoutineId): boolean {
    const status = this.getDailyRoutineActions()
    if (status.remaining <= 0) return false
    if (this.dailyRoutineUsed.includes(action)) return false
    this.dailyRoutineUsed.push(action)
    const fx = DAILY_ROUTINE_EFFECTS[action]
    if (fx.health > 0) this.health.health = Math.min(100, this.health.health + fx.health)
    if (fx.exerciseDays > 0) this.health.exerciseDaysActive = Math.max(this.health.exerciseDaysActive, fx.exerciseDays)
    if (fx.nextDayIncomeBoost > 0) this.dailyReadBonusUntilDay = gameDay(this.gameTimeMs) + 1
    if (fx.networkIncomeShare > 0) {
      this.creditMoney(Math.floor(this.incomePerDay() * fx.networkIncomeShare), { source: 'reward', countsAsEarned: false, metadata: { kind: 'network' } })
    }
    if (fx.spouseSatisfaction > 0 && this.dynasty.spouseId) {
      this.dynasty.spouseSatisfaction = Math.min(100, (this.dynasty.spouseSatisfaction ?? 70) + fx.spouseSatisfaction)
    }
    if (fx.childHappiness > 0) {
      for (const c of this.dynasty.children) c.happiness = Math.min(100, (c.happiness ?? 60) + fx.childHappiness)
    }
    this.relieveStress(fx.stress)
    this.emit({ type: 'money_changed' })
    return true
  }

  dailyReadBonusUntilDay = 0

  // ---- Eş Etkileşimi ----
  /** Eşe hediye bedeli (salt-okunur). */
  spouseGiftCost(): number { return SPOUSE_GIFT_COST }

  /** Evlilik krizinde parayla çözme bedeli (salt-okunur). */
  marriageCrisisCost(): number { return MARRIAGE_CRISIS_COST }

  /** Salt-okunur: eş hediyesinin etkisi (bedel, memnuniyet artışı, stres rahatlaması). */
  spouseGiftEffect(): { cost: number; satisfaction: number; stressRelief: number } {
    return { cost: SPOUSE_GIFT_COST, satisfaction: SPOUSE_GIFT_SATISFACTION, stressRelief: SPOUSE_GIFT_STRESS_RELIEF }
  }

  giveSpouseGift(): boolean {
    if (!this.dynasty.spouseId) return false
    const cost = this.spouseGiftCost()
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'spouse_gift' } })
    this.dynasty.spouseSatisfaction = Math.min(100, (this.dynasty.spouseSatisfaction ?? 70) + SPOUSE_GIFT_SATISFACTION)
    this.relieveStress(SPOUSE_GIFT_STRESS_RELIEF)
    this.addGazette(requiredDomainText('gz_spouse_gift'), 'player')
    this.emit({ type: 'money_changed' })
    this.emit({ type: 'dynasty_update', kind: 'spouse_gift', name: this.dynasty.spouseName ?? '' })
    return true
  }

  resolveMarriageCrisis(spendMoney: boolean): void {
    if (!this.dynasty.spouseId) return // guard: pending preserved when no spouse
    if (spendMoney) {
      const cost = this.marriageCrisisCost()
      if (this.canAfford(cost)) {
        this.debitMoney(cost, { source: 'expense', metadata: { kind: 'marriage_crisis' } })
        this.dynasty.spouseSatisfaction = Math.min(100, (this.dynasty.spouseSatisfaction ?? 0) + 40)
        this.emit({ type: 'money_changed' })
      }
    } else {
      this.dynasty.spouseSatisfaction = Math.min(100, (this.dynasty.spouseSatisfaction ?? 0) + 25)
      this.relieveStress(10)
    }
    // Clear AFTER all effects applied — if guard failed above, pending is preserved
    this.pendingDecisions = this.pendingDecisions.filter(d => d.type !== 'marriage_crisis')
    this.emit({ type: 'dynasty_update', kind: 'crisis_resolved', name: this.dynasty.spouseName ?? '' })
  }

  // ---- Çocuk Etkileşimi ----
  setChildParentingStyle(childId: string, style: ParentingStyle): void {
    const child = this.dynasty.children.find((c) => c.id === childId)
    if (!child) return
    // ENG2-05: tek seferlik bonus — aynı çocukta tekrar tekrar 'free' seçmek mutluluğu çiftlemez
    // (eski kayıtta zaten 'free' olan çocuk bonusu almış sayılır).
    const wasFree = child.parentingStyle === 'free'
    child.parentingStyle = style
    if (style === 'free' && !child.freeStyleBonusGiven && !wasFree) {
      child.happiness = Math.min(100, (child.happiness ?? 60) + 15)
    }
    if (style === 'free') child.freeStyleBonusGiven = true
    this.emit({ type: 'dynasty_update', kind: 'child_parenting', name: child.name })
  }

  /** Salt-okunur (TAPS2-08): çocukla vakit geçirilebilir mi? reason: 'unknown' | 'done_today' | 'max_happy' | null. */
  childTimeStatus(childId: string): { canSpend: boolean; reason: 'unknown' | 'done_today' | 'max_happy' | null } {
    const child = this.dynasty.children.find((c) => c.id === childId)
    if (!child) return { canSpend: false, reason: 'unknown' }
    if (child.lastTimeDay === gameDay(this.gameTimeMs)) return { canSpend: false, reason: 'done_today' }
    if ((child.happiness ?? 60) >= 100) return { canSpend: false, reason: 'max_happy' }
    return { canSpend: true, reason: null }
  }

  spendTimeWithChild(childId: string): boolean {
    const child = this.dynasty.children.find((c) => c.id === childId)
    if (!child) return false
    // Günde çocuk başına bir kez ve mutluluk tavanındayken yok: eskiden sınırsız bedava stres rahatlamasıydı.
    if (!this.childTimeStatus(childId).canSpend) return false
    child.lastTimeDay = gameDay(this.gameTimeMs)
    child.happiness = Math.min(100, (child.happiness ?? 60) + 10)
    this.relieveStress(5)
    this.emit({ type: 'dynasty_update', kind: 'child_time', name: child.name })
    return true
  }

  setChildCareer(childId: string, career: ChildCareer): void {
    const child = this.dynasty.children.find((c) => c.id === childId)
    if (!child) return
    child.career = career
    this.addGazette(fmt('gz_child_career', { child: child.name, career: childCareerDef(career)?.name ?? '' }), 'player')
    this.emit({ type: 'dynasty_update', kind: 'child_career', name: child.name })
  }

  annualFocusBonus: string | null = null
  annualFocusBonusUntilDay = 0

  applyAnnualFocus(
    focus: 'work' | 'family' | 'health' | 'social',
    decision?:
      | { type: 'annual_summary'; year: number }
      | { type: 'age_milestone'; age: number },
  ): boolean {
    type FocusDecisionIdentity =
      | { type: 'annual_summary'; year: number }
      | { type: 'age_milestone'; age: number }

    const toIdentity = (d: (typeof this.pendingDecisions)[number]): FocusDecisionIdentity | null => {
      if (d.type === 'annual_summary') return { type: 'annual_summary', year: d.year }
      if (d.type === 'age_milestone') return { type: 'age_milestone', age: d.age }
      return null
    }

    const pendingFocus = this.pendingDecisions
      .map(toIdentity)
      .filter((d): d is FocusDecisionIdentity => d !== null)
    const target = decision ?? (pendingFocus.length === 1 ? pendingFocus[0]! : null)
    if (!target) return false

    const hasTarget = this.pendingDecisions.some((d) => (
      target.type === 'annual_summary'
        ? d.type === 'annual_summary' && d.year === target.year
        : d.type === 'age_milestone' && d.age === target.age
    ))
    if (!hasTarget) return false

    const day = gameDay(this.gameTimeMs)
    this.annualFocusBonus = focus
    this.annualFocusBonusUntilDay = day + 30
    if (focus === 'family') {
      this.relieveStress(15)
      this.health.health = Math.min(100, this.health.health + 5)
      this.addGazette(requiredDomainText('gz_focus_family'), 'player')
    } else if (focus === 'health') {
      this.health.health = Math.min(100, this.health.health + 20)
      this.health.exerciseDaysActive = 30
      this.addGazette(requiredDomainText('gz_focus_health'), 'player')
    } else if (focus === 'social') {
      this.reputation = Math.min(100, this.reputation + 15)
      this.addGazette(requiredDomainText('gz_focus_social'), 'player')
    } else if (focus === 'work') {
      this.addGazette(requiredDomainText('gz_focus_work'), 'player')
    }
    this.pendingDecisions = this.pendingDecisions.filter((d) => (
      target.type === 'annual_summary'
        ? d.type !== 'annual_summary' || d.year !== target.year
        : d.type !== 'age_milestone' || d.age !== target.age
    ))
    this.emit({ type: 'money_changed' })
    return true
  }
  buyResidence(id: ResidenceId, count: number = 1): boolean {
    this.ensureDailyPlan()
    const res = RESIDENCES.find((r) => r.id === id)
    if (!res || count < 1) return false
    const totalCost = res.buyCost * count
    if (totalCost > 0 && !this.canAfford(totalCost)) return false
    if (totalCost > 0) {
      this.debitMoney(totalCost, { source: 'expense', metadata: { kind: 'residence', id } })
      this.emit({ type: 'money_changed' })
    }
    // Auto move-in only if currently renting
    if (this.lifestyle.residence === 'kira') this.lifestyle.residence = id
    if (res.buyCost > 0) {
      for (let i = 0; i < count; i++) {
        this.lifestyle.ownedResidences.push({
          id,
          purchasedDay: gameDay(this.gameTimeMs),
          isRenting: false,
          rentalMonthlyIncome: defaultRentalIncome(id),
        })
      }
      this.recordDailyEvent('life_item_bought')
    }
    return true
  }

  sellResidence(id: ResidenceId, count: number = 1): boolean {
    const ownedAll = this.lifestyle.ownedResidences.filter((e) => e.id === id)
    if (ownedAll.length === 0) return false
    const isHome = this.lifestyle.residence === id
    // Keep at least 1 if it's home; sell rest
    const sellable = isHome ? ownedAll.length - 1 : ownedAll.length
    const sellCount = Math.min(count, sellable)
    if (sellCount <= 0) return false
    let removed = 0
    let gained = 0
    for (let i = this.lifestyle.ownedResidences.length - 1; i >= 0 && removed < sellCount; i--) {
      if (this.lifestyle.ownedResidences[i].id === id) {
        gained += residenceSellValue(id)
        this.lifestyle.ownedResidences.splice(i, 1)
        removed++
      }
    }
    if (gained > 0) this.creditMoney(gained, { source: 'asset_sell', countsAsEarned: false, metadata: { kind: 'residence', id } })
    if (!this.lifestyle.ownedResidences.some((e) => e.id === this.lifestyle.residence)) {
      this.lifestyle.residence = 'kira'
    }
    return removed > 0
  }

  /**
   * Oturulan (bonusların geçerli olduğu) konutu değiştir. Sahip olunan bir konut
   * olmalı ('kira' her zaman seçilebilir). Eski konut artık satılabilir.
   */
  setActiveResidence(id: ResidenceId): boolean {
    if (id !== 'kira') {
      const entries = this.lifestyle.ownedResidences.filter((e) => e.id === id)
      if (entries.length === 0) return false
      // Kiraya verilmiş kopyaların hepsi kiradaysa biri oturulabilir hale gelir.
      if (entries.every((e) => e.isRenting)) entries[0]!.isRenting = false
    }
    this.lifestyle.residence = id
    this.emit({ type: 'money_changed' })
    return true
  }

  setRentResidence(id: ResidenceId, renting: boolean, count: number = 999): boolean {
    let affected = 0
    for (const entry of this.lifestyle.ownedResidences) {
      if (entry.id !== id) continue
      if (renting && this.lifestyle.residence === id && !entry.isRenting) {
        // Skip the one you live in
        continue
      }
      if (entry.isRenting !== renting && affected < count) {
        entry.isRenting = renting
        affected++
      }
    }
    return affected > 0
  }

  buyVehicle(id: VehicleId, count: number = 1): boolean {
    this.ensureDailyPlan()
    const veh = VEHICLES.find((v) => v.id === id)
    if (!veh || count < 1) return false
    const totalCost = veh.buyCost * count
    if (totalCost > 0 && !this.canAfford(totalCost)) return false
    if (totalCost > 0) {
      this.debitMoney(totalCost, { source: 'expense', metadata: { kind: 'vehicle', id } })
      this.emit({ type: 'money_changed' })
    }
    // Auto switch only if currently walking
    if (this.lifestyle.vehicle === 'yuruyus') this.lifestyle.vehicle = id
    if (veh.buyCost > 0) {
      for (let i = 0; i < count; i++) {
        this.lifestyle.ownedVehicles.push({
          id,
          purchasedDay: gameDay(this.gameTimeMs),
          isRenting: false,
          rentalMonthlyIncome: defaultVehicleRentalIncome(id),
        })
      }
      this.recordDailyEvent('life_item_bought')
    }
    return true
  }

  sellVehicle(id: VehicleId, count: number = 1): boolean {
    const ownedAll = this.lifestyle.ownedVehicles.filter((e) => e.id === id)
    if (ownedAll.length === 0) return false
    const isCurrent = this.lifestyle.vehicle === id
    const sellable = isCurrent ? ownedAll.length - 1 : ownedAll.length
    const sellCount = Math.min(count, sellable)
    if (sellCount <= 0) return false
    let removed = 0
    let gained = 0
    for (let i = this.lifestyle.ownedVehicles.length - 1; i >= 0 && removed < sellCount; i--) {
      if (this.lifestyle.ownedVehicles[i].id === id) {
        gained += vehicleSellValue(id)
        this.lifestyle.ownedVehicles.splice(i, 1)
        removed++
      }
    }
    if (gained > 0) this.creditMoney(gained, { source: 'asset_sell', countsAsEarned: false, metadata: { kind: 'vehicle', id } })
    if (!this.lifestyle.ownedVehicles.some((e) => e.id === this.lifestyle.vehicle)) {
      this.lifestyle.vehicle = 'yuruyus'
    }
    return removed > 0
  }

  /** Aktif aracı değiştir (bonuslar aktif olanı izler). 'yuruyus' her zaman seçilebilir. */
  setActiveVehicle(id: VehicleId): boolean {
    if (id !== 'yuruyus') {
      const entries = this.lifestyle.ownedVehicles.filter((e) => e.id === id)
      if (entries.length === 0) return false
      if (entries.every((e) => e.isRenting)) entries[0]!.isRenting = false
    }
    this.lifestyle.vehicle = id
    this.emit({ type: 'money_changed' })
    return true
  }

  setRentVehicle(id: VehicleId, renting: boolean, count: number = 999): boolean {
    let affected = 0
    for (const entry of this.lifestyle.ownedVehicles) {
      if (entry.id !== id) continue
      if (renting && this.lifestyle.vehicle === id && !entry.isRenting) continue
      if (entry.isRenting !== renting && affected < count) {
        entry.isRenting = renting
        affected++
      }
    }
    return affected > 0
  }

  buyPet(id: PetId): boolean {
    this.ensureDailyPlan()
    const pet = PETS.find((p) => p.id === id)
    if (!pet) return false
    if (!this.canAfford(pet.buyCost)) return false
    this.debitMoney(pet.buyCost, { source: 'expense', metadata: { kind: 'pet', id } })
    this.emit({ type: 'money_changed' })
    if (!this.lifestyle.pets.includes(id)) this.lifestyle.pets.push(id)
    const entry: OwnedPetEntry = {
      id,
      name: randomPetName(id),
      adoptedDay: gameDay(this.gameTimeMs),
      lifespanDays: petLifespanDays(id),
    }
    if (!this.lifestyle.ownedPets) this.lifestyle.ownedPets = []
    this.lifestyle.ownedPets.push(entry)
    this.recordDailyEvent('life_item_bought')
    return true
  }

  /**
   * Salt-okunur durum (TAPS1-03): bu rahatlama etkinliği şimdi satın alınabilir mi, değilse neden?
   * reason: 'unknown' | 'active' (aynı etki sürüyor, daysLeft gün) | 'no_stress' (stres zaten 0) | 'cost' (para yetmiyor) | null.
   */
  wellbeingStatus(id: WellbeingActivityId): {
    canBuy: boolean
    reason: 'unknown' | 'active' | 'no_stress' | 'cost' | null
    daysLeft: number
    cost: number
    /** Satın alındığında ANINDA düşecek stres (V4 LS-06): min(mevcut stres, etkinliğin tam etkisi). */
    relief: number
    /** H3-08: BU etkinliğin kendi etkisi sürüyor mu (ortak sayaç değil). */
    ownActive: boolean
    /** Başka bir dinlenme/seyahat etkisi sürüyorsa kalan gün (bu etkinlik satın alınmamış olsa da). */
    otherActiveDays: number
  } {
    const act = WELLBEING_ACTIVITIES.find((a) => a.id === id)
    if (!act) return { canBuy: false, reason: 'unknown', daysLeft: 0, cost: 0, relief: 0, ownActive: false, otherActiveDays: 0 }
    const cost = act.cost
    const relief = Math.max(0, Math.min(this.lifestyle.stress, act.stressReduction))
    const day = gameDay(this.gameTimeMs)
    const until = id === 'terapi' ? this.lifestyle.therapyActiveUntilDay : (this.lifestyle.wellbeingUntil?.[id] ?? 0)
    const daysLeft = Math.max(0, until - day)
    const otherActiveDays = Math.max(0, this.lifestyle.vacationActiveUntilDay - day)
    const ownActive = daysLeft > 0
    if (ownActive) return { canBuy: false, reason: 'active', daysLeft, cost, relief, ownActive, otherActiveDays }
    if (this.lifestyle.stress < 1) return { canBuy: false, reason: 'no_stress', daysLeft: 0, cost, relief, ownActive, otherActiveDays }
    if (!this.canAfford(cost)) return { canBuy: false, reason: 'cost', daysLeft: 0, cost, relief, ownActive, otherActiveDays }
    return { canBuy: true, reason: null, daysLeft: 0, cost, relief, ownActive, otherActiveDays }
  }

  buyWellbeing(id: WellbeingActivityId): boolean {
    this.ensureDailyPlan()
    const act = WELLBEING_ACTIVITIES.find((a) => a.id === id)
    if (!act) return false
    const cost = act.cost // getter: ekonomiyle ölçeklenir; tek okuma → tutarlı
    const st = this.wellbeingStatus(id)
    if (st.reason === 'active' || st.reason === 'no_stress') return false // aynı etki sürerken/etkisizken ücret kesilmez
    if (!this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'wellbeing', id } })
    this.emit({ type: 'money_changed' })
    this.relieveStress(act.stressReduction)
    const currentDay = gameDay(this.gameTimeMs)
    if (id === 'terapi') {
      this.lifestyle.therapyActiveUntilDay = currentDay + act.durationDays
    } else {
      this.lifestyle.vacationActiveUntilDay = Math.max(this.lifestyle.vacationActiveUntilDay, currentDay + act.durationDays)
    }
    if (!this.lifestyle.wellbeingUntil) this.lifestyle.wellbeingUntil = {}
    this.lifestyle.wellbeingUntil[id] = currentDay + act.durationDays
    this.recordDailyEvent('wellbeing_completed')
    return true
  }

  private tickCalendarEvents(): void {
    const dayKey = localDayKey()
    if (this.lastCalendarEmitDay === dayKey) return
    for (const ev of activeCalendarEvents()) {
      const headline = calendarHeadline(ev)
      this.addGazette(headline, 'calendar')
      this.emit({ type: 'calendar_event', headline, emoji: ev.emoji })
    }
    this.lastCalendarEmitDay = dayKey
  }

  private tickInsurance(day: number): void {
    if (day === this.lastInsuranceChargeDay) return
    this.lastInsuranceChargeDay = day
    const cost = this.dailyInsurancePremium()
    if (cost > 0 && this.money >= cost) {
      // Defter üzerinden: çıplak `money -= cost` hiçbir iz bırakmıyordu ve
      // sigorta HER oyun günü kesildiği için oyuncu parasının nereye gittiğini
      // göremiyordu.
      this.debitMoney(cost, { source: 'expense', metadata: { kind: 'insurance' } })
    } else if (cost > 0) {
      // TAPS2-14 / ENG-10: ödenemeyen poliçe sessizce "aktif" kalmasın; kapat ve haber ver.
      const lapsed = (Object.keys(this.insurance) as (keyof InsuranceState)[]).filter((k) => this.insurance[k])
      for (const k of lapsed) this.insurance[k] = false
      if (lapsed.length > 0) {
        this.addGazette(requiredDomainText('gz_insurance_lapsed'), 'crisis')
        this.emit({ type: 'insurance_lapsed', kinds: lapsed.map(String), cost })
      }
    }
  }

  /**
   * Stres RAHATLAMASI — iki sayacı birden düşürür.
   * Oyunda iki ayrı stres alanı var: career.stress (Kariyer sayfasında gösterilir
   * ve pasif geliri %20'ye kadar vergilendirir) ve lifestyle.stress (sağlığı
   * eritir, Yaşam/Profil sayfalarında gösterilir). Rahatlama yalnız birine
   * işlenirse oyuncu parayı öder, gösterilen stres hiç kıpırdamaz — Kariyer →
   * Sağlık sekmesindeki tüm butonlar tam olarak böyle davranıyordu.
   */
  private relieveStress(amount: number): void {
    if (!(amount > 0)) return
    this.addStress(-amount)
  }

  /**
   * TEK YAZMA NOKTASI — stres. `career.stress` ve `lifestyle.stress` kayıt
   * formatında iki alan olarak kalır ama her yazma buradan geçer; böylece
   * Kariyer ve Yaşam sayfaları her zaman aynı sayıyı gösterir.
   */
  private setStress(value: number): void {
    this.stressValue = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0
  }

  /** Tek stres deposu (ENG2-10): career.stress ve lifestyle.stress aynı sayıyı okur/yazar; ayrışmaları imkânsızdır. */
  private stressValue = 15
  private linkStress(): void {
    for (const holder of [this.career, this.lifestyle] as { stress: number }[]) {
      Object.defineProperty(holder, 'stress', {
        configurable: true,
        enumerable: true,
        get: () => this.stressValue,
        set: (v: number) => { this.setStress(v) },
      })
    }
  }

  private addStress(delta: number): void {
    this.setStress(this.stressValue + delta)
  }

  /** Yükleme: iki alan ayrışmışsa (eski kayıt) düşük olanı al — 100'e kilitli eski kayıt cezalandırılmaz. */
  private reconcileStress(): void {
    // Yükleme sırasında iki nesne yeni oluşturulur: ham (kayıtlı) değerler okunur, sonra tek depoya bağlanır.
    const raw = (o: { stress: number }): number => {
      const d = Object.getOwnPropertyDescriptor(o, 'stress')
      const v = d && 'value' in d ? d.value as number : o.stress
      return Number.isFinite(v) ? v : 0
    }
    const m = Math.min(raw(this.career), raw(this.lifestyle))
    this.linkStress()
    this.setStress(m)
  }

  private tickCommodities(): void {
    if (Date.now() - this.lastCommodityTick < 8000) return
    this.lastCommodityTick = Date.now()
    tickCommodityPrices(this.commodities)
  }

  private tickInvestmentOffers(day: number): void {
    if (this.investmentOffer && Date.now() > this.investmentOffer.expiresAt) {
      this.investmentOffer = null
    }
    if (day - this.lastInvestmentOfferDay < 5) return
    if (this.investmentOffer) return
    this.lastInvestmentOfferDay = day
    const offer = createInvestmentOffer(this.incomePerDay(), day)
    this.investmentOffer = offer
    this.emit({ type: 'investment_offer', offer })
  }

  private tickPendingInvestments(day: number): void {
    const resolved: PendingInvestment[] = []
    for (const inv of this.pendingInvestments) {
      if (day < inv.resolveGameDay) continue
      const roll = inv.minReturn + Math.random() * (inv.maxReturn - inv.minReturn)
      const payout = Math.floor(inv.cost * roll)
      // ENG-12: yalnız kâr (ödeme − anapara) kazanç sayılır; anapara geri dönüşü totalEarned'i şişirmez.
      this.creditMoney(payout, { source: 'reward', countsAsEarned: false, earnedAmount: Math.max(0, payout - inv.cost), metadata: { kind: 'investment_payout' } })
      this.emit({ type: 'investment_payout', amount: payout, cost: inv.cost })
      this.addGazette(fmt('gz_startup_payout', { name: this.playerName.trim() || 'Baron', amount: formatMoney(payout) }), 'market')
      resolved.push(inv)
    }
    if (resolved.length > 0) {
      this.pendingInvestments = this.pendingInvestments.filter((i) => !resolved.includes(i))
    }
  }

  private maybeSpawnCrisis(day: number): void {
    if (this.activeCrisis && !this.activeCrisis.resolved) return
    if (day - this.lastCrisisGameDay < 60) return
    if (Math.random() > 0.04) return
    const id = pickRandomCrisis()
    const def = crisisDef(id)
    this.activeCrisis = {
      crisisId: id,
      startedAt: Date.now(),
      expiresAt: Date.now() + def.durationMs,
      resolved: false,
    }
    this.lastCrisisGameDay = day
    this.addGazette(headlineCrisis(this.playerName, crisisTitle(def)), 'crisis')
    this.emit({ type: 'crisis_started', crisisId: id, title: crisisTitle(def) })
  }

  private tickCrisisExpiry(): void {
    if (!this.activeCrisis || this.activeCrisis.resolved) return
    if (Date.now() <= this.activeCrisis.expiresAt) return
    this.resolveCrisis('timeout')
  }

  /**
   * Kriz gelir çarpanı SÜRELİ ve kalıcıdır (ENG-01): bitiş zamanı epoch olarak saklanır,
   * çarpan yalnız süre dolmamışken uygulanır. Eskiden window.setTimeout ile sıfırlanıyordu;
   * sayfa yenilenince zamanlayıcı kayboluyor, çarpan kalıcı oluyordu.
   */
  private setCrisisIncome(mult: number, durationMs: number): void {
    this.crisisIncomeMult = mult
    this.crisisIncomeUntil = Date.now() + durationMs
  }

  /** Şu an geçerli kriz gelir çarpanı (süre bittiyse 1). Salt-okunur. */
  crisisIncomeFactor(): number {
    return Date.now() < this.crisisIncomeUntil ? this.crisisIncomeMult : 1
  }

  /** Kriz gelir cezasının kalan süresi (ms); yoksa 0. Salt-okunur. */
  crisisIncomeRemainingMs(): number {
    return Math.max(0, this.crisisIncomeUntil - Date.now())
  }

  /**
   * Salt-okunur (ENG2-05): kriz seçeneğinin nakit bedeli. resolveCrisis aynı değeri tahsil eder.
   * 0 = ücretsiz seçenek.
   */
  crisisChoiceCost(crisisId: string, choiceId: string): number {
    if (crisisId === 'scandal') {
      if (choiceId === 'lobby') return Math.floor(Math.max(8000, this.incomePerDay() * 0.25))
      if (choiceId === 'pay') return Math.floor(Math.max(5000, this.incomePerDay() * 0.15))
      return 0
    }
    if (crisisId === 'rival_attack' && choiceId !== 'pricewar' && choiceId !== 'retreat' && choiceId !== 'timeout') {
      const rival = this.rivals.find((r) => r.relation !== 'merged')
      return rival ? Math.floor(mergeRivalCost(rival) * 0.15) : 0
    }
    return 0
  }

  resolveCrisis(choiceId: string): boolean {
    if (!this.activeCrisis || this.activeCrisis.resolved) return false
    const id = this.activeCrisis.crisisId
    // ENG2-09: bedelli seçenek ödenemiyorsa REDDEDİLİR (kriz açık kalır, başka seçenek seçilebilir);
    // eskiden ödenmemiş bedel "ödendi/lobi yaptın" diye yazılıp kriz bedavaya kapanıyordu.
    const choiceCost = choiceId === 'timeout' ? 0 : this.crisisChoiceCost(id, choiceId)
    if (choiceCost > 0 && !this.canAfford(choiceCost)) return false
    let summary = ''
    this.activeCrisis.resolved = true

    if (choiceId === 'timeout') {
      // ENG-09: cevaplanmamış (çoğu kez hiç görülmemiş) kararlar otomatik ceza uygulamaz;
      // kriz sessizce geçer. Cezalar yalnız oyuncunun bilinçli seçimlerinden gelir.
      summary = fmt('crisis_sum_timeout', {})
    } else if (id === 'economic') {
      if (choiceId === 'sell') {
        this.setCrisisIncome(0.8, 60_000)
        summary = fmt('crisis_sum_economic_sell', {})
      } else if (choiceId === 'hold') {
        this.setCrisisIncome(0.6, 90_000)
        this.crisisHoldBonusUntil = Date.now() + 90_000
        summary = fmt('crisis_sum_economic_hold', {})
      } else if (choiceId === 'buy') {
        const loan = Math.min(this.maxAvailableLoan(), Math.floor(this.incomePerDay() * 5))
        if (loan > 0) this.bankTakeLoan(loan)
        this.crisisHoldBonusUntil = Date.now() + 120_000
        summary = fmt('crisis_sum_economic_buy', {})
      } else {
        this.setCrisisIncome(0.6, 60_000)
        summary = fmt('crisis_sum_economic_undecided', {})
      }
    } else if (id === 'scandal') {
      if (choiceId === 'lobby') {
        this.debitMoney(choiceCost, { source: 'expense', metadata: { kind: 'crisis_lobby' } })
        this.addReputation(reputationFromLobby())
        summary = fmt('crisis_sum_scandal_lobby', {})
      } else if (choiceId === 'pay') {
        this.debitMoney(choiceCost, { source: 'expense', metadata: { kind: 'crisis_fine' } })
        this.addReputation(-5)
        summary = fmt('crisis_sum_scandal_pay', {})
      } else {
        this.addReputation(CRISIS_SCANDAL_DENY_REPUTATION)
        summary = fmt('crisis_sum_scandal_deny', {})
      }
    } else if (id === 'rival_attack') {
      const rival = this.rivals.find((r) => r.relation !== 'merged')
      if (choiceId === 'pricewar') {
        this.setCrisisIncome(0.75, 75_000)
        if (rival) rival.attitude = Math.max(-100, rival.attitude - 5)
        summary = fmt('crisis_sum_rival_pricewar', {})
      } else if (choiceId === 'retreat') {
        // Metin "3 gün" (= 36 sn gerçek süre) diyordu; süre buna eşitlendi (ENG2-09).
        this.setCrisisIncome(0.85, 3 * MS_PER_GAME_DAY)
        summary = fmt('crisis_sum_rival_retreat', {})
      } else if (rival) {
        if (choiceCost > 0) this.debitMoney(choiceCost, { source: 'expense', metadata: { kind: 'crisis_merger_table' } })
        cooperateWithRival(rival)
        summary = fmt('crisis_sum_rival_merge', { rival: rival.name })
      }
    }

    this.addGazette(`${this.playerName.trim() || 'Baron'}: ${requiredDomainText(`crisis_${id}_title`)} — ${summary}`, 'crisis')
    this.emit({ type: 'crisis_resolved', crisisId: id, choiceId, summary })
    this.activeCrisis = null
    this.emit({ type: 'money_changed' })
    return true
  }

  toggleInsurance(kind: keyof InsuranceState): void {
    this.insurance[kind] = !this.insurance[kind]
  }

  buyCommodity(id: CommodityId, units: number): boolean {
    const price = this.commodities.prices[id] ?? 0
    const cost = Math.floor(price * units)
    if (cost <= 0 || !this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'commodity_buy', id } })
    const prev = this.commodities.holdings[id] ?? 0
    const prevAvg = this.commodities.avgBuy[id] ?? 0
    this.commodities.holdings[id] = prev + units
    this.commodities.avgBuy[id] = prev > 0 ? (prevAvg * prev + price * units) / (prev + units) : price
    this.emit({ type: 'money_changed' })
    return true
  }

  sellCommodity(id: CommodityId, units: number): boolean {
    const held = this.commodities.holdings[id] ?? 0
    if (units <= 0 || units > held) return false
    const price = this.commodities.prices[id] ?? 0
    this.commodities.holdings[id] = held - units
    const proceeds = Math.floor(price * units)
    const basis = Math.floor((this.commodities.avgBuy[id] ?? price) * units)
    // Yalnız kâr kazanç sayılır (hisse satışıyla aynı kural); anapara geri dönüşü totalEarned'i şişirmez.
    this.creditMoney(proceeds, { source: 'asset_sell', countsAsEarned: false, earnedAmount: Math.max(0, proceeds - basis), metadata: { kind: 'commodity_sell', id } })
    if (held - units <= 0) this.commodities.avgBuy[id] = 0
    return true
  }

  acceptInvestmentOffer(): boolean {
    if (!this.investmentOffer) return false
    const offer = this.investmentOffer
    if (!this.canAfford(offer.cost)) return false
    this.debitMoney(offer.cost, { source: 'expense', metadata: { kind: 'investment_offer' } })
    this.pendingInvestments.push({
      offerId: offer.id,
      cost: offer.cost,
      resolveGameDay: offer.resolveGameDay,
      minReturn: offer.minReturn,
      maxReturn: offer.maxReturn,
    })
    this.investmentOffer = null
    this.emit({ type: 'money_changed' })
    return true
  }

  dismissInvestmentOffer(): void {
    this.investmentOffer = null
  }

  /** Salt-okunur: franchise şubelerinin toplam pasif gelir bonusu (gelir çarpanına +bonus). */
  franchiseBonusInfo(): { branches: number; bonus: number; pct: number; perBranch: number } {
    const bonus = franchiseIncomeBonus(this.franchises)
    return { branches: this.franchises.length, bonus, pct: Math.round(bonus * 1000) / 10, perBranch: this.franchises[0]?.incomeMult ?? 0.08 }
  }

  canOpenFranchise(producerId: string): boolean {
    return (this.producers[producerId] ?? 0) >= BRANCH_MIN_UNITS
  }

  /** @deprecated v5: franchise = şube. Eski çağrılar için; yeni arayüz `branchPreview` kullanır. */
  franchiseOpenStatus(producerId: string, city: FranchiseCity): { canOpen: boolean; reason: string | null; cost: number; owned: number; requiredOwned: number; repRequired: number } {
    const pv = this.branchPreview(producerId, city)
    const canOpen = pv.status === 'open' && pv.afford
    return { canOpen, reason: canOpen ? null : pv.status, cost: pv.cost, owned: pv.owned, requiredOwned: BRANCH_MIN_UNITS, repRequired: this.cityMetaOf(city).repReq }
  }

  /** @deprecated v5: franchise = şube (eski kayıtlardaki +%8 global bonus ayrıca korunur). */
  openFranchise(producerId: string, city: FranchiseCity): boolean {
    return this.openBranch(producerId, city)
  }

  hireNamedManager(id: NamedManagerId): boolean {
    if (this.namedManagers.some((m) => m.id === id)) return false
    const def = namedManagerDef(id)
    if (!def || !this.managerUnlockStatus(id).unlocked || !this.canAfford(this.namedManagerHireCost(id))) return false
    this.debitMoney(this.namedManagerHireCost(id), { source: 'manager_hire', metadata: { kind: 'named_manager', manager: id } })
    this.namedManagers.push({ id, hiredGameDay: gameDay(this.gameTimeMs) })
    this.pendingUndo = {
      id: `nm_${id}_${Date.now()}`,
      kind: 'named_manager',
      label: fmt('undo_named_manager_fmt', { name: managerDisplayName(def) }),
      cost: Math.max(1000, Math.floor(this.namedManagerHireCost(id) * 0.2)),
      expiresAt: Date.now() + 60_000,
      namedManagerId: id,
    }
    this.emit({ type: 'undo_available', label: this.pendingUndo.label, cost: this.pendingUndo.cost, undoId: this.pendingUndo.id })
    this.addGazette(fmt('gz_mentor_joined', { mentor: def.name, player: this.playerName.trim() || 'Baron' }), 'player')
    this.emit({ type: 'money_changed' })
    return true
  }

  // ── TUR14 P5: isimli menajer firma ataması ────────────────────────────────
  /** İsimli menajer işe alma bedeli: prestij ağacı (İK Departmanı −%25) ve prestij dükkânı (İnsan Kaynakları −%15) indirimleriyle. */
  namedManagerHireCost(id: NamedManagerId): number {
    const def = namedManagerDef(id)
    if (!def) return 0
    let cost = Math.floor(def.hireCost * (1 - managerCostDiscount(this.prestigeTree)))
    if (this.prestigeShopPurchased.includes('manager_discount')) cost = Math.floor(cost * 0.85)
    return cost
  }

  isNamedManagerHired(id: NamedManagerId): boolean {
    return this.namedManagers.some((m) => m.id === id)
  }

  /** Bu menajerin atanmış olduğu firma (yoksa undefined). Bir menajer tek firmada. */
  namedManagerAssignedFirm(id: NamedManagerId): string | undefined {
    for (const [firmId, mgrId] of Object.entries(this.firmManagerAssignments)) {
      if (mgrId === id) return firmId
    }
    return undefined
  }

  /** Bu firmaya atanmış isimli menajer (yoksa undefined). */
  firmAssignedManager(producerId: string): NamedManagerId | undefined {
    return this.firmManagerAssignments[producerId]
  }

  /**
   * TUR14 P5 — Atama önizlemesi (SALT-OKUNUR, MUTASYONSUZ). UI kendi yüzde
   * formülünü yazmaz; bu API tek kaynaktır. `projectedIncome`, atama SONRASI
   * gerçek `producerIncome` ile BİREBİR eşleşir.
   */
  managerHireStatus(producerId: string, managerId: NamedManagerId): {
    producerId: string
    managerId: NamedManagerId
    owned: boolean
    hired: boolean
    eligible: boolean
    canHire: boolean
    code: 'ok' | 'not_found' | 'not_owned' | 'not_eligible' | 'firm_level_required' | 'already_here' | 'firm_has_manager' | 'assigned_elsewhere' | 'locked' | 'insufficient_money'
    reason: 'ok' | 'not_found' | 'not_owned' | 'not_eligible' | 'firm_level_required' | 'already_here' | 'firm_has_manager' | 'assigned_elsewhere' | 'locked' | 'insufficient'
    missingMoney: number
    missingRequirement: string | null
    requiredFirmLevel: number
    firmLevel: number
    salaryPerDay: number
    hireCost: number
    incomeBefore: number
    incomeAfter: number
    grossDailyDelta: number
    netDailyDelta: number
    paybackDays: number | null
    appliesToFirm: boolean
    applicabilityType: ManagerApplicability
    currentIncome: number
    projectedIncome: number
    incomeDelta: number
    dailySalary: number
    alreadyHired: boolean
    assignedFirmId: string | null
    canAssign: boolean
    /** Boştaki (işe alınmış) menajerin yeni göreve başlarken ödediği yeniden görevlendirme ücreti (işe alım bedeli DEĞİL); ilk işe alımda 0. */
    reassignFee: number
  } {
    const def = namedManagerDef(managerId)
    const prod = PRODUCER_BY_ID.get(producerId)
    const ownedCount = this.producers[producerId] ?? 0
    const owned = ownedCount > 0
    const alreadyHired = this.isNamedManagerHired(managerId)
    const assignedFirmId = this.namedManagerAssignedFirm(managerId) ?? null
    const currentFirmManagerId = this.firmManagerAssignments[producerId] ?? null
    // TUR15-B — Önizleme maaşı TEK KAYNAKTAN: atama gerçekleşseydi settlement'ın
    // keseceği gerçek maaş (managerDailySalaryFor), geçici atama bloğunda ölçülür.
    let dailySalary = 0
    const hireCost = alreadyHired ? 0 : this.namedManagerHireCost(managerId)
    const applicabilityType: ManagerApplicability = def && prod
      ? managerApplicability(def, producerId, !!prod.illegal)
      : null
    const requiredFirmLevel = def ? managerRequiredFirmLevel(def, producerId) : 1
    const firmLevel = prod ? this.producerLevel(producerId) : 0
    const currentIncomeNow = prod ? Math.round(this.producerIncome(prod)) : 0
    // TAPS1-05: karşılaştırma tabanı HER ZAMAN "menajersiz" gelirdir. Atanmış menajer varken eski kod
    // mevcut menajeri taban alıyor, mevcut menajerin kartı 0 katkı / zarar gösteriyordu.
    let incomeBefore = currentIncomeNow
    let incomeAfter = currentIncomeNow
    if (def && prod && owned && applicabilityType !== null) {
      const prev = this.firmManagerAssignments[producerId]
      try {
        delete this.firmManagerAssignments[producerId]
        incomeBefore = Math.round(this.producerIncome(prod))
        this.firmManagerAssignments[producerId] = managerId
        incomeAfter = Math.round(this.producerIncome(prod))
        dailySalary = this.managerDailySalaryFor(producerId)
      } finally {
        if (prev === undefined) delete this.firmManagerAssignments[producerId]
        else this.firmManagerAssignments[producerId] = prev
      }
    }
    let reason: 'ok' | 'not_found' | 'not_owned' | 'not_eligible' | 'firm_level_required' | 'already_here' | 'firm_has_manager' | 'assigned_elsewhere' | 'locked' | 'insufficient' = 'ok'
    let code: 'ok' | 'not_found' | 'not_owned' | 'not_eligible' | 'firm_level_required' | 'already_here' | 'firm_has_manager' | 'assigned_elsewhere' | 'locked' | 'insufficient_money' = 'ok'
    const reassignFee = alreadyHired && !assignedFirmId ? this.managerReassignFee(managerId) : 0
    if (!def) reason = 'not_found'
    else if (!prod || ownedCount <= 0) reason = 'not_owned'
    else if (applicabilityType === null) reason = 'not_eligible'
    else if (firmLevel < requiredFirmLevel) reason = 'firm_level_required'
    else if (assignedFirmId === producerId) reason = 'already_here'
    else if (currentFirmManagerId && currentFirmManagerId !== managerId) reason = 'firm_has_manager'
    else if (assignedFirmId && assignedFirmId !== producerId) reason = 'assigned_elsewhere'
    else if (!alreadyHired && !this.managerUnlockStatus(managerId).unlocked) reason = 'locked'
    else if (!this.canAfford(hireCost + reassignFee)) reason = 'insufficient'
    if (reason === 'insufficient') code = 'insufficient_money'
    else code = reason
    const grossDailyDelta = incomeAfter - incomeBefore
    const netDailyDelta = grossDailyDelta - dailySalary
    const missingMoney = reason === 'insufficient' ? Math.max(0, hireCost + reassignFee - Math.floor(this.money)) : 0
    const paybackDays = hireCost > 0 && netDailyDelta > 0 ? Math.ceil(hireCost / netDailyDelta) : null
    return {
      producerId,
      managerId,
      owned,
      hired: alreadyHired,
      eligible: !!def && !!prod && owned && applicabilityType !== null && firmLevel >= requiredFirmLevel,
      canHire: reason === 'ok',
      code,
      reason,
      missingMoney,
      missingRequirement: reason === 'not_eligible' ? 'manager_not_applicable'
        : reason === 'firm_level_required' ? 'firm_level'
        : reason === 'firm_has_manager' ? 'firm_has_manager'
        : reason === 'assigned_elsewhere' ? 'assigned_elsewhere'
        : reason === 'locked' ? 'locked'
        : null,
      requiredFirmLevel,
      firmLevel,
      salaryPerDay: dailySalary,
      hireCost,
      incomeBefore,
      incomeAfter,
      grossDailyDelta,
      netDailyDelta,
      paybackDays,
      appliesToFirm: applicabilityType !== null,
      applicabilityType,
      currentIncome: currentIncomeNow,
      projectedIncome: incomeAfter,
      incomeDelta: grossDailyDelta,
      dailySalary,
      alreadyHired,
      assignedFirmId,
      canAssign: reason === 'ok',
      reassignFee,
    }
  }

  /**
   * TAPS1-06: firmaya ŞU AN atanmış menajerin gerçek rakamları (tek kaynak). UI statik def.dailySalary /
   * nominal bonus yerine bunu okur. Atanmış menajer yoksa null.
   */
  assignedManagerSummary(producerId: string): {
    managerId: NamedManagerId
    salaryPerDay: number
    grossDailyDelta: number
    netDailyDelta: number
    incomeWithout: number
    incomeWith: number
    bonusPct: number
  } | null {
    const mgr = this.firmManagerAssignments[producerId]
    const prod = PRODUCER_BY_ID.get(producerId)
    if (!mgr || !prod) return null
    const st = this.managerHireStatus(producerId, mgr)
    const bonusPct = st.incomeBefore > 0 ? Math.round((st.incomeAfter / st.incomeBefore - 1) * 100) : 0
    return {
      managerId: mgr,
      salaryPerDay: st.salaryPerDay,
      grossDailyDelta: st.grossDailyDelta,
      netDailyDelta: st.netDailyDelta,
      incomeWithout: st.incomeBefore,
      incomeWith: st.incomeAfter,
      bonusPct,
    }
  }

  /** Salt-okunur: atanabilir bir isimli menajer var mı? (günlük görev uygunluğu; `budgetMult` bedel tamponu) */
  canAssignAnyNamedManager(budgetMult = 1): boolean {
    for (const p of PRODUCERS) {
      if ((this.producers[p.id] ?? 0) <= 0 || this.firmManagerAssignments[p.id]) continue
      for (const m of NAMED_MANAGERS) {
        const st = this.managerHireStatus(p.id, m.id)
        if (st.canHire) return true
        if (st.reason === 'insufficient' && this.money >= (st.hireCost + st.reassignFee) * budgetMult) return true
      }
    }
    return false
  }

  /**
   * H1-04/H2-05 — Menajerin BİR firmadaki gerçek kazancı (tek kaynak; UI kendi yüzde/maaş formülü yazmaz).
   * Menajer yalnız atandığı TEK firmada çalışır: `bonusPct` o firmanın geliri üzerindeki artış,
   * `grossPerDay` brüt katkı, `netPerDay` = brüt − maaş, `paybackDays` = işe alım bedeli / net (alınmışsa null).
   */
  managerRealGain(managerId: NamedManagerId, firmId: string): {
    managerId: NamedManagerId
    firmId: string
    applies: boolean
    eligible: boolean
    bonusPct: number
    grossPerDay: number
    salaryPerDay: number
    netPerDay: number
    hireCost: number
    paybackDays: number | null
    incomeWithout: number
    incomeWith: number
  } {
    const st = this.managerHireStatus(firmId, managerId)
    return {
      managerId,
      firmId,
      applies: st.appliesToFirm,
      eligible: st.eligible,
      bonusPct: st.incomeBefore > 0 ? Math.round((st.incomeAfter / st.incomeBefore - 1) * 1000) / 10 : 0,
      grossPerDay: st.grossDailyDelta,
      salaryPerDay: st.salaryPerDay,
      netPerDay: st.netDailyDelta,
      hireCost: st.hireCost,
      paybackDays: st.paybackDays,
      incomeWithout: st.incomeBefore,
      incomeWith: st.incomeAfter,
    }
  }

  /** Bu menajer için SAHİP OLUNAN firmalar arasında en yüksek net günlük kazancı veren firma (yoksa null). */
  managerBestFirm(managerId: NamedManagerId): ReturnType<GameState['managerRealGain']> | null {
    let best: ReturnType<GameState['managerRealGain']> | null = null
    const own = this.namedManagerAssignedFirm(managerId)
    for (const p of PRODUCERS) {
      if ((this.producers[p.id] ?? 0) <= 0) continue
      const occupant = this.firmManagerAssignments[p.id]
      if (occupant && occupant !== managerId) continue
      if (own === p.id) continue
      const g = this.managerRealGain(managerId, p.id)
      if (!g.eligible || g.netPerDay <= 0) continue
      if (!best || g.netPerDay > best.netPerDay) best = g
    }
    return best
  }

  previewManagerAssignment(producerId: string, managerId: NamedManagerId): ReturnType<GameState['managerHireStatus']> {
    return this.managerHireStatus(producerId, managerId)
  }

  /**
   * Firmaya isimli menajer ata. Henüz işe alınmamışsa işe alma bedeli BİR KEZ
   * ödenir; firmalar arası taşımada tekrar bedel alınmaz. Bir menajer aynı anda
   * tek firmada aktif olur (eski firmadan otomatik çözülür).
   */
  assignFirmManager(producerId: string, managerId: NamedManagerId): { ok: boolean; reason: string } {
    const def = namedManagerDef(managerId)
    if (!def) return { ok: false, reason: 'not_found' }
    const prod = PRODUCER_BY_ID.get(producerId)
    const owned = this.producers[producerId] ?? 0
    if (owned <= 0) return { ok: false, reason: 'not_owned' }
    if (!prod || managerApplicability(def, producerId, !!prod.illegal) === null) return { ok: false, reason: 'not_eligible' }
    if (this.firmManagerAssignments[producerId] === managerId) return { ok: false, reason: 'already_here' }
    if (this.producerLevel(producerId) < managerRequiredFirmLevel(def, producerId)) return { ok: false, reason: 'firm_level_required' }
    if (this.firmManagerAssignments[producerId]) return { ok: false, reason: 'firm_has_manager' }
    const prevFirm = this.namedManagerAssignedFirm(managerId)
    if (prevFirm && prevFirm !== producerId) return { ok: false, reason: 'assigned_elsewhere' }
    const alreadyHired = this.isNamedManagerHired(managerId)
    if (alreadyHired) {
      // Boştaki menajerin yeniden görevlendirme ücreti (işe alım bedeli değil).
      const fee = this.managerReassignFee(managerId)
      if (!this.canAfford(fee)) return { ok: false, reason: 'insufficient' }
      if (fee > 0) this.debitMoney(fee, { source: 'expense', metadata: { kind: 'manager_reassign', manager: managerId, firm: producerId } })
    }
    if (!alreadyHired) {
      if (!this.managerUnlockStatus(managerId).unlocked) return { ok: false, reason: 'locked' }
      const hireCost = this.namedManagerHireCost(managerId)
      if (!this.canAfford(hireCost)) return { ok: false, reason: 'insufficient' }
      this.debitMoney(hireCost, { source: 'manager_hire', metadata: { manager: managerId, firm: producerId } })
      this.namedManagers.push({ id: managerId, hiredGameDay: gameDay(this.gameTimeMs) })
    }
    // Manager identity is exclusive; a manager must be dismissed before another firm can assign them.
    this.firmManagerAssignments[producerId] = managerId
    // TAPS1-01: isimli atama günlük plan görevini ve manager bekleyen görevleri tamamlar.
    this.recordDailyEvent('manager_hired')
    this.emit({ type: 'money_changed' })
    this.emit({ type: 'purchase' })
    return { ok: true, reason: 'ok' }
  }

  /** Firmadan menajeri görevden al — menajer işe alınmış (boşta/yedekte) kalır, maaş kesilir. */
  unassignFirmManager(producerId: string): boolean {
    if (!this.firmManagerAssignments[producerId]) return false
    delete this.firmManagerAssignments[producerId]
    if (!hasManager(this.managers, producerId)) this.managerAutoBuy[producerId] = false // menajersiz firmada auto-buy kalmaz
    this.emit({ type: 'money_changed' })
    this.emit({ type: 'purchase' })
    return true
  }

  // ── v4: menajer kadrosu (geri çek / taşı / işten çıkar / liste) ─────────────
  /**
   * Boştaki menajer MAAŞ ALMAZ (maaş yalnız görevdeyken, firmanın gerçek katkısı üzerinden kesilir).
   * Yeni göreve başlarken (yedekten atama veya firmalar arası taşıma) bir kerelik yeniden görevlendirme
   * ücreti ödenir: işe alım bedelinin %3'ü (en az ₺500). İşe alım bedeli bir daha ÖDENMEZ.
   */
  managerReassignFee(id: NamedManagerId): number {
    const def = namedManagerDef(id)
    if (!def) return 0
    return Math.max(500, Math.floor(this.namedManagerHireCost(id) * 0.03))
  }

  /** Sahip olunan farklı firma türü sayısı (menajer açılış koşulu). */
  private ownedFirmTypeCount(): number {
    let n = 0
    for (const p of PRODUCERS) if ((this.producers[p.id] ?? 0) > 0) n++
    return n
  }

  /**
   * Menajerin açılış durumu. İşe alınmış menajer HER ZAMAN açıktır. Koşullar: toplam kazanç, farklı firma
   * türü sayısı, halka arz sayısı, itibar. `missing` eksik her koşulu (gereken / mevcut) verir.
   */
  managerUnlockStatus(id: NamedManagerId): {
    unlocked: boolean
    missing: { kind: 'totalEarned' | 'firmTypes' | 'ipoCount' | 'reputation'; need: number; have: number }[]
  } {
    const def = namedManagerDef(id)
    if (!def) return { unlocked: false, missing: [] }
    if (this.isNamedManagerHired(id)) return { unlocked: true, missing: [] }
    const u = def.unlock
    const missing: { kind: 'totalEarned' | 'firmTypes' | 'ipoCount' | 'reputation'; need: number; have: number }[] = []
    if (u?.totalEarned != null && this.totalEarned < u.totalEarned) missing.push({ kind: 'totalEarned', need: u.totalEarned, have: this.totalEarned })
    if (u?.firmTypes != null && this.ownedFirmTypeCount() < u.firmTypes) missing.push({ kind: 'firmTypes', need: u.firmTypes, have: this.ownedFirmTypeCount() })
    if (u?.ipoCount != null && this.ipoCount < u.ipoCount) missing.push({ kind: 'ipoCount', need: u.ipoCount, have: this.ipoCount })
    if (u?.reputation != null && this.reputation < u.reputation) missing.push({ kind: 'reputation', need: u.reputation, have: this.reputation })
    return { unlocked: missing.length === 0, missing }
  }

  /** Kadro satırı durumu: working (firmada), idle (yedekte), available (açık, henüz alınmadı), locked. */
  managerRoster(): {
    id: NamedManagerId
    status: 'working' | 'idle' | 'available' | 'locked'
    firmId: string | null
    hired: boolean
    hireCost: number
    reassignFee: number
    salaryNow: number
    /** H1-04: bu menajer için şu anki en iyi firma (net günlük kazanç) — kadro "öner" satırı. */
    bestFirmId: string | null
    bestNetPerDay: number
    bestPaybackDays: number | null
    missing: { kind: 'totalEarned' | 'firmTypes' | 'ipoCount' | 'reputation'; need: number; have: number }[]
  }[] {
    const order = { working: 0, idle: 1, available: 2, locked: 3 } as const
    const rows = NAMED_MANAGERS.map((m, idx) => {
      const hired = this.isNamedManagerHired(m.id)
      const firmId = this.namedManagerAssignedFirm(m.id) ?? null
      const un = this.managerUnlockStatus(m.id)
      const status: 'working' | 'idle' | 'available' | 'locked' = hired ? (firmId ? 'working' : 'idle') : un.unlocked ? 'available' : 'locked'
      const bestG = status === 'locked' || status === 'working' ? null : this.managerBestFirm(m.id)
      return {
        bestFirmId: bestG?.firmId ?? null,
        bestNetPerDay: bestG?.netPerDay ?? 0,
        bestPaybackDays: bestG?.paybackDays ?? null,
        idx,
        id: m.id,
        status,
        firmId,
        hired,
        hireCost: hired ? 0 : this.namedManagerHireCost(m.id),
        reassignFee: hired ? this.managerReassignFee(m.id) : 0,
        salaryNow: firmId ? this.managerDailySalaryFor(firmId) : 0,
        missing: un.missing,
      }
    })
    rows.sort((a, b) => order[a.status] - order[b.status] || a.idx - b.idx)
    return rows.map(({ idx: _i, ...r }) => r)
  }

  /** Kadro başlığı toplamları. salaryPerDay === assignedManagerDailySalary() (settlement'ın kestiği tutar). */
  managerTotals(): { hired: number; working: number; idle: number; salaryPerDay: number } {
    const hired = this.namedManagers.filter((m) => namedManagerDef(m.id)).length
    let working = 0
    for (const m of this.namedManagers) if (namedManagerDef(m.id) && this.namedManagerAssignedFirm(m.id)) working++
    return { hired, working, idle: hired - working, salaryPerDay: this.assignedManagerDailySalary() }
  }

  /** Atamaları geçici değiştirip salt-okunur ölçüm yapar; her durumda eski haline döner. */
  private withTempManagerAssignments<T>(mutate: (a: Record<string, NamedManagerId>) => void, read: () => T): T {
    const saved = this.firmManagerAssignments
    this.firmManagerAssignments = { ...saved }
    try {
      mutate(this.firmManagerAssignments)
      return read()
    } finally {
      this.firmManagerAssignments = saved
    }
  }

  /**
   * Menajer değişikliği önizlemesi (SALT-OKUNUR). `toFirmId` null → yedeğe al (geri çek / işten çıkar);
   * aksi halde o firmaya TAŞI (menajer şu an başka firmadaysa), ya da ATA (yedekteyse; hiç alınmamışsa
   * işe alım dahil). Gösterilen her sayı değişiklik SONRASI gerçek `producerIncome` /
   * `assignedManagerDailySalary` / `incomePerDay` ile birebir eşleşir.
   */
  previewManagerChange(id: NamedManagerId, toFirmId: string | null): {
    ok: boolean
    kind: 'bench' | 'move' | 'assign'
    reason: 'ok' | 'not_found' | 'not_hired' | 'idle' | 'same_firm' | 'not_owned' | 'not_eligible' | 'firm_level_required' | 'firm_has_manager' | 'locked' | 'insufficient'
    fromFirmId: string | null
    toFirmId: string | null
    /** Yeniden görevlendirme ücreti (yedekten atama veya taşıma). */
    fee: number
    /** İlk işe alım bedeli (yalnız hiç alınmamış menajerin atamasında). */
    hireCost: number
    from: { before: number; after: number } | null
    to: { before: number; after: number } | null
    salaryBefore: number
    salaryAfter: number
    totalIncomeBefore: number
    totalIncomeAfter: number
    netBefore: number
    netAfter: number
    autoBuyOffFirmId: string | null
  } {
    const def = namedManagerDef(id)
    const hired = this.isNamedManagerHired(id)
    const fromFirmId = this.namedManagerAssignedFirm(id) ?? null
    const kind: 'bench' | 'move' | 'assign' = toFirmId === null ? 'bench' : fromFirmId ? 'move' : 'assign'
    const salaryBefore = this.assignedManagerDailySalary()
    const totalIncomeBefore = Math.round(this.incomePerDay())
    const fromProd = fromFirmId ? PRODUCER_BY_ID.get(fromFirmId) : undefined
    const toProd = toFirmId ? PRODUCER_BY_ID.get(toFirmId) : undefined
    const inc = (p: ProducerDef | undefined): number => (p ? Math.round(this.producerIncome(p)) : 0)
    const fromBefore = inc(fromProd)
    const toBefore = inc(toProd)
    let reason: ReturnType<GameState['previewManagerChange']>['reason'] = 'ok'
    let fee = 0
    let hireCost = 0
    if (!def) reason = 'not_found'
    else if (kind === 'bench') {
      if (!hired) reason = 'not_hired'
      else if (!fromFirmId) reason = 'idle'
    } else if (kind === 'move') {
      fee = this.managerReassignFee(id)
      if (fromFirmId === toFirmId) reason = 'same_firm'
      else if (!toProd || (this.producers[toFirmId!] ?? 0) <= 0) reason = 'not_owned'
      else if (managerApplicability(def, toFirmId!, !!toProd.illegal) === null) reason = 'not_eligible'
      else if (this.producerLevel(toFirmId!) < managerRequiredFirmLevel(def, toFirmId!)) reason = 'firm_level_required'
      else if (this.firmManagerAssignments[toFirmId!]) reason = 'firm_has_manager'
      else if (!this.canAfford(fee)) reason = 'insufficient'
    } else {
      const st = this.managerHireStatus(toFirmId!, id)
      fee = hired ? this.managerReassignFee(id) : 0
      hireCost = hired ? 0 : this.namedManagerHireCost(id)
      reason = st.reason === 'already_here' ? 'same_firm' : st.reason === 'assigned_elsewhere' ? 'ok' : st.reason
    }
    const after = this.withTempManagerAssignments(
      (a) => {
        if (reason === 'idle' || reason === 'not_found' || reason === 'not_hired') return
        if (fromFirmId) delete a[fromFirmId]
        if (toFirmId !== null && (reason === 'ok' || reason === 'insufficient')) a[toFirmId] = id
      },
      () => ({
        from: inc(fromProd),
        to: inc(toProd),
        salary: this.assignedManagerDailySalary(),
        total: Math.round(this.incomePerDay()),
      }),
    )
    const autoBuyOffFirmId = fromFirmId && this.managerAutoBuy[fromFirmId] && !hasManager(this.managers, fromFirmId) ? fromFirmId : null
    return {
      ok: reason === 'ok',
      kind,
      reason,
      fromFirmId,
      toFirmId,
      fee,
      hireCost,
      from: fromFirmId ? { before: fromBefore, after: after.from } : null,
      to: toFirmId ? { before: toBefore, after: after.to } : null,
      salaryBefore,
      salaryAfter: after.salary,
      totalIncomeBefore,
      totalIncomeAfter: after.total,
      netBefore: totalIncomeBefore - salaryBefore,
      netAfter: after.total - after.salary,
      autoBuyOffFirmId,
    }
  }

  /** Geri çek: menajer firmadan alınıp YEDEĞE geçer (işe alım bedeli geri ödenmez, tekrar ödenmez; boşta maaş yok). */
  takeBackNamedManager(id: NamedManagerId): boolean {
    const firm = this.namedManagerAssignedFirm(id)
    if (!firm) return false
    return this.unassignFirmManager(firm)
  }

  /** Taşı: aynı menajeri başka bir sahip olunan firmaya doğrudan atar; yeniden görevlendirme ücreti ödenir. */
  moveNamedManager(id: NamedManagerId, toFirmId: string): { ok: boolean; reason: string } {
    const pv = this.previewManagerChange(id, toFirmId)
    if (!pv.ok) return { ok: false, reason: pv.reason }
    const from = pv.fromFirmId!
    if (pv.fee > 0) this.debitMoney(pv.fee, { source: 'expense', metadata: { kind: 'manager_reassign', manager: id, firm: toFirmId, from } })
    delete this.firmManagerAssignments[from]
    if (!hasManager(this.managers, from)) this.managerAutoBuy[from] = false
    this.firmManagerAssignments[toFirmId] = id
    this.recordDailyEvent('manager_hired')
    this.emit({ type: 'money_changed' })
    this.emit({ type: 'purchase' })
    return { ok: true, reason: 'ok' }
  }

  /** İşten çıkar: menajer KAYBEDİLİR (kadrodan silinir, iade yok). Yeniden almak işe alım bedelini yeniden öder. */
  fireNamedManager(id: NamedManagerId): boolean {
    if (!this.isNamedManagerHired(id)) return false
    const firm = this.namedManagerAssignedFirm(id)
    if (firm) {
      delete this.firmManagerAssignments[firm]
      if (!hasManager(this.managers, firm)) this.managerAutoBuy[firm] = false
    }
    this.namedManagers = this.namedManagers.filter((m) => m.id !== id)
    if (this.pendingUndo?.kind === 'named_manager' && this.pendingUndo.namedManagerId === id) this.pendingUndo = null
    this.emit({ type: 'money_changed' })
    this.emit({ type: 'purchase' })
    return true
  }

  /**
   * TUR15-B — Firma bazlı menajer maaşının TEK KAYNAĞI. Settlement, snapshot,
   * önizleme ve UI hepsi bunu kullanır; maaş türetilmiş değerdir, save edilmez.
   *
   * 'economic' menajer: maaş = round(max(0, marjinal günlük brüt katkı) × salaryShare).
   * Marjinal katkı state'e DOKUNMADAN hesaplanır: producerIncomeFactors çıktısı
   * aynı çarpım sırasıyla, 'manager' faktörü atlanarak yeniden katlanır (managersız
   * gelir). 'utility' menajer (zara) sabit dailySalary alır.
   */
  managerDailySalaryFor(firmId: string): number {
    const mgrId = this.firmManagerAssignments[firmId]
    if (!mgrId) return 0
    if ((this.producers[firmId] ?? 0) <= 0) return 0
    const mdef = namedManagerDef(mgrId)
    if (!mdef) return 0
    if (mdef.role === 'utility' || mdef.salaryShare === undefined) return mdef.dailySalary
    const def = PRODUCER_BY_ID.get(firmId)
    if (!def) return 0
    const f = this.producerIncomeFactors(def)
    if (f.owned === 0) return 0
    let mult = 1
    let multWithoutManager = 1
    for (const factor of f.factors) {
      mult *= factor.mult
      if (factor.id !== 'manager') multWithoutManager *= factor.mult
    }
    const gross = f.base * f.owned * mult * f.passiveMult
    const withoutManager = f.base * f.owned * multWithoutManager * f.passiveMult
    return Math.round(Math.max(0, gross - withoutManager) * mdef.salaryShare)
  }

  /** Atanmış (ve firması hâlâ ayakta olan) menajerlerin toplam günlük maaşı. */
  assignedManagerDailySalary(): number {
    let total = 0
    for (const firmId of Object.keys(this.firmManagerAssignments)) {
      total += this.managerDailySalaryFor(firmId)
    }
    return total
  }

  /**
   * TUR15-B — `producerId`'den `addedQty` kadar satın alınsaydı, TÜM atanmış
   * menajerlerin toplam günlük maaşının ne olacağı (tek kaynak: `managerDailySalaryFor`
   * / `assignedManagerDailySalary`, formül burada TEKRARLANMAZ). Yalnız satın alınan
   * firmanın kendi menajerini değil — global synergy/passive çarpanlar üzerinden
   * DİĞER firmalara atanmış ekonomik menajerlerin maaşını da etkileyebileceğinden
   * toplam yeniden hesaplanır.
   *
   * `projectedProducerIncome` ile birebir aynı saflık deseni: adet + empire
   * (politics.level, football) geçici olarak projeksiyona eşitlenir, okuma
   * bittikten sonra `finally` içinde eksiksiz geri yüklenir.
   */
  projectedAssignedManagerDailySalary(producerId: string, addedQty: number): number {
    const owned = this.producers[producerId] ?? 0
    const target = Math.max(0, owned + addedQty)
    const had = Object.prototype.hasOwnProperty.call(this.producers, producerId)
    const prev = this.producers[producerId]
    const prevPoliticsLevel = this.empire.politics.level
    const prevFootball = this.empire.football
    this.empire.football = prevFootball.map((c) => ({ ...c }))
    this.producers[producerId] = target
    try {
      syncEmpireFromProducers(this.empire, this.producers)
      return this.assignedManagerDailySalary()
    } finally {
      if (had) this.producers[producerId] = prev!
      else delete this.producers[producerId]
      this.empire.politics.level = prevPoliticsLevel
      this.empire.football = prevFootball
    }
  }

  acceptRivalAllianceOffer(): boolean {
    if (!this.pendingRivalOffer) return false
    // TAPS2-17: süresi dolmuş teklif kabul edilemez (günlük tick temizlemeden önceki pencere).
    if (Date.now() > this.pendingRivalOffer.expiresAt) {
      this.pendingRivalOffer = null
      return false
    }
    const rival = rivalById(this.rivals, this.pendingRivalOffer.rivalId)
    if (!rival) return false
    const before = this.sharesOfRivalCities(rival.id)
    acceptRivalAlliance(rival)
    this.bumpCityVer()
    this.logRivalEffect('coop', rival.id, before)
    this.addGazette(fmt('gz_rival_deal', { rival: rival.name }), 'player') // oyuncunun kendi anlaşması
    this.pendingRivalOffer = null
    return true
  }

  declineRivalAlliance(): void {
    this.pendingRivalOffer = null
  }

  /** Salt-okunur (ENG2-07): yeraltı pazarı eyleminin günlük bedeli ve neden açılamadığı. */
  undergroundMarketStatus(action: UndergroundMarketAction): { active: boolean; dailyCost: number; heatGain: number; canToggleOn: boolean; reason: 'active' | 'locked' | 'insufficient' | null } {
    const def = undergroundActionDef(action)
    const active = this.undergroundMarketActive.includes(action)
    let reason: 'active' | 'locked' | 'insufficient' | null = null
    if (active) reason = 'active'
    else if (!hasMechanic(this.victoryMechanics, 'shadow_network') && action === 'intel_leak') reason = 'locked'
    else if (!this.canAfford(def.dailyCost)) reason = 'insufficient'
    return { active, dailyCost: def.dailyCost, heatGain: def.heatGain, canToggleOn: reason === null, reason }
  }

  /** Açık yeraltı pazarı eylemlerinin toplam GÜNLÜK bedeli (her oyun günü hesaptan kesilir). */
  undergroundMarketDailyCost(): number {
    return this.undergroundMarketActive.reduce((sum, a) => sum + undergroundActionDef(a).dailyCost, 0)
  }

  toggleUndergroundMarket(action: UndergroundMarketAction): boolean {
    if (!hasMechanic(this.victoryMechanics, 'shadow_network') && action === 'intel_leak') return false
    const idx = this.undergroundMarketActive.indexOf(action)
    if (idx >= 0) {
      this.undergroundMarketActive.splice(idx, 1)
      return true
    }
    const def = undergroundActionDef(action)
    if (!this.canAfford(def.dailyCost)) return false
    this.undergroundMarketActive.push(action)
    this.illegalHeat = Math.min(100, this.illegalHeat + def.heatGain)
    this.emit({ type: 'illegal_heat', heat: this.illegalHeat })
    return true
  }

  payAdvisorTip(): AdvisorTip | null {
    if (!this.advisorTip || !this.canAfford(ADVISOR_FEE)) return null
    this.debitMoney(ADVISOR_FEE, { source: 'expense', metadata: { kind: 'advisor_fee' } })
    this.emit({ type: 'money_changed' })
    return this.advisorTip
  }

  hasVictoryMechanic(m: VictoryMechanic): boolean {
    return hasMechanic(this.victoryMechanics, m)
  }

  dynastyAcademyActive(): boolean {
    return hasMechanic(this.victoryMechanics, 'dynasty_academy')
  }

  progressPath(): ProgressPathSnapshot {
    return progressPathSnapshot(this.totalEarned, this.ipoCount, this.ipoValue())
  }

  baronDynastySummary(): ReturnType<typeof dynastyHistorySummary> {
    return dynastyHistorySummary(this.baronHistory)
  }

  activeCityId(): CityId {
    return this.cities.activeCity
  }

  private finalizeBaronOnDeath(causeLabel: string, causeEmoji: string, causeId: DeathCauseId): BaronRecord {
    const birthYear = gameCalendarDate((this.currentBaronStartedGameDay - 1) * MS_PER_GAME_DAY).getUTCFullYear()
    const deathYear = gameYear(this.gameTimeMs)
    const club = this.empire.football.find((c) => (this.producers[c.clubId] ?? 0) > 0)
    const stage = currentWorldStage(this.baronLifePeakNetWorth)
    const snapshot: BaronLifeSnapshot = {
      playerName: this.playerName,
      birthYear,
      deathYear,
      age: this.playerAge(),
      startedGameDay: this.currentBaronStartedGameDay,
      deathGameDay: gameDay(this.gameTimeMs),
      causeId,
      causeLabel,
      causeEmoji,
      peakNetWorth: this.baronLifePeakNetWorth,
      totalEarnedLife: Math.max(0, this.totalEarned - this.baronLifeEarnedStart),
      generation: this.dynasty.generation,
      politicsLevel: this.empire.politics.level,
      hasFootballClub: !!club,
      footballLeague: club ? leagueName(club.leagueLevel) : '',
      childCrisisCount: this.baronLifeChildCrises,
      raidsWithoutInsurance: this.baronLifeRaidsUninsured,
      hadInsurance: this.insurance.business || this.insurance.illegal || this.insurance.dynasty,
      factoriesLostToRaid: this.baronLifeFactoryRaidDamage,
      nearPresidency: this.empire.politics.level === 'bakan' && this.presidentSeasons >= 2,
      victoriesCount: this.victoriesUnlocked.length,
      reachedForbes: stage.id === 'forbes' || stage.id === 'endgame',
      baronNumber: this.baronCounter,
    }
    const record = buildBaronRecord(snapshot)
    this.baronHistory = [record, ...this.baronHistory].slice(0, 50)
    this.baronCounter++
    return record
  }

  private resetBaronLifeTracking(): void {
    this.currentBaronStartedGameDay = gameDay(this.gameTimeMs)
    this.baronLifePeakNetWorth = this.financeNetWorth()
    this.baronLifeEarnedStart = this.totalEarned
    this.baronLifeRaidsUninsured = 0
    this.baronLifeChildCrises = 0
    this.baronLifeFactoryRaidDamage = 0
    this.dynasty.pendingDeath = null
    // Yeni yönetici daha genç başlar (devir 25 / mirasçısız ölüm −8 yıl): yaş dönümü kararları yeniden gelebilir ve
    // ölen baronun yaşına ait bekleyen yaş-dönümü kartı yeni yöneticiye "50 yaş" diye kalmaz.
    const age = this.playerAge()
    this.ageMilestonesShown = this.ageMilestonesShown.filter((m) => m <= age)
    this.pendingDecisions = this.pendingDecisions.filter((d) => d.type !== 'age_milestone' || d.age <= age)
  }

  /**
   * TUR14 P5 — Firma satış önizlemesi (TEK KAYNAK, MUTASYONSUZ). Panelin
   * gösterdiği "alınacak para / gelir düşüşü / kalan adet" gerçek satışla birebir.
   * Gelir düşüşü için producers'ı geçici azaltır, producerIncome'u ölçer, restore eder.
   */
  sellProducerPreview(id: string, count: number): { count: number; refund: number; incomeNow: number; incomeAfter: number; incomeDrop: number; remaining: number } {
    const owned = this.producers[id] ?? 0
    const def = PRODUCER_BY_ID.get(id)
    const n = Math.max(0, Math.min(Math.floor(count), owned))
    if (!def || n <= 0) {
      const inc = def ? Math.round(this.producerIncome(def)) : 0
      return { count: 0, refund: 0, incomeNow: inc, incomeAfter: inc, incomeDrop: 0, remaining: owned }
    }
    const refund = Math.floor(this.producerCostFor(def, owned - n, n) * 0.55)
    const incomeNow = Math.round(this.producerIncome(def))
    this.producers[id] = owned - n
    let incomeAfter = incomeNow
    try {
      incomeAfter = Math.round(this.producerIncome(def))
    } finally {
      this.producers[id] = owned
    }
    return { count: n, refund, incomeNow, incomeAfter, incomeDrop: Math.max(0, incomeNow - incomeAfter), remaining: owned - n }
  }

  sellProducer(id: string, count = 1): boolean {
    const owned = this.producers[id] ?? 0
    if (count <= 0 || count > owned) return false
    const def = PRODUCER_BY_ID.get(id)
    if (!def) return false
    const refund = Math.floor(this.producerCostFor(def, owned - count, count) * 0.55)
    this.producers[id] = owned - count
    // Tamamen kapanan firmada görev ilişkileri geri alma için saklanır (geri alma "aynen geri" olsun).
    let soldAssignedManager: NamedManagerId | undefined
    let soldGenericManager = false
    let soldAutoBuy = false
    if ((this.producers[id] ?? 0) <= 0) {
      // Firma tamamen kapandı: generic müdür + atanmış isimli menajer boşa çıkar.
      // İsimli menajer işe alınmış kalır (boşta), maaşı ertesi günden kesilir.
      soldGenericManager = hasManager(this.managers, id)
      soldAssignedManager = this.firmManagerAssignments[id]
      soldAutoBuy = !!this.managerAutoBuy[id]
      if (soldGenericManager) this.managers[id] = false
      if (soldAssignedManager) delete this.firmManagerAssignments[id]
      this.managerAutoBuy[id] = false // menajersiz/kapalı firmada otomatik alım kalmaz
    }
    syncEmpireFromProducers(this.empire, this.producers)
    this.creditMoney(refund, { source: 'firm_sell', countsAsEarned: false, metadata: { firm: id, count } }) // satış ana parası — kazanç DEĞİL
    this.pendingUndo = {
      id: `sell_${id}_${Date.now()}`,
      kind: 'sell_producer',
      label: fmt('undo_sell_fmt', { name: producerName(def) }),
      cost: Math.max(200, Math.floor(refund * 0.12)),
      // LS-15: iki düğmeyi okuyup seçmek için 10 sn kısaydı; satış geri alma penceresi 25 sn.
      expiresAt: Date.now() + 25_000,
      producerId: id,
      soldCount: count,
      soldCost: refund,
      soldAssignedManager,
      soldGenericManager,
      soldAutoBuy,
    }
    this.emit({ type: 'undo_available', label: this.pendingUndo.label, cost: this.pendingUndo.cost, undoId: this.pendingUndo.id })
    this.emit({ type: 'purchase' })
    return true
  }

  executeUndo(): boolean {
    const u = this.pendingUndo
    if (!u || Date.now() > u.expiresAt) return false
    // Geri alma bedeli ve satış iadesi tek seferde karşılanabilmeli; yetmezse hiçbir değişiklik yapılmaz
    // (eskiden bedel düşülüp iade kısmı sessizce 0'a kırpılıyordu).
    if (!this.canAfford(u.cost + (u.soldCost ?? 0))) return false
    this.debitMoney(u.cost, { source: 'expense', metadata: { kind: 'undo' } })
    if (u.kind === 'manager_hire' && u.producerId) {
      this.managers[u.producerId] = false
    } else if (u.kind === 'named_manager' && u.namedManagerId) {
      this.namedManagers = this.namedManagers.filter((m) => m.id !== u.namedManagerId)
    } else if (u.kind === 'sell_producer' && u.producerId && u.soldCount) {
      this.producers[u.producerId] = (this.producers[u.producerId] ?? 0) + u.soldCount
      if (u.soldCost) this.debitMoney(u.soldCost, { source: 'expense', metadata: { kind: 'undo_sale' } })
      // Firma tamamen satılmışsa menajeri ve otomatik alım ayarı satıştan önceki haline döner
      // (menajer hâlâ işe alınmış, başka firmada değil ve bu firmada boş görev varsa).
      const pid = u.producerId
      if (u.soldGenericManager) this.managers[pid] = true
      const mid = u.soldAssignedManager
      if (mid && !this.firmManagerAssignments[pid] && this.isNamedManagerHired(mid) && !this.namedManagerAssignedFirm(mid)) {
        this.firmManagerAssignments[pid] = mid
      }
      if (u.soldAutoBuy && this.canAutoBuyFirm(pid)) this.managerAutoBuy[pid] = true
      syncEmpireFromProducers(this.empire, this.producers)
    }
    this.pendingUndo = null
    this.emit({ type: 'money_changed' })
    return true
  }

  dismissUndo(): void {
    this.pendingUndo = null
  }

  private tickUndoExpiry(): void {
    if (this.pendingUndo && Date.now() > this.pendingUndo.expiresAt) {
      this.pendingUndo = null
    }
  }

  /* ═══════════════════ v5: şehir haritası · şubeler · pazar payı (Cities.ts) ═══════════════════ */

  private cityVer = 0
  private branchIdx: Map<string, CityBranch[]> | null = null
  private cityBonusCache: { ver: number; rel: string; bonus: Map<string, number> } | null = null

  private cityRt(): CityRuntime {
    return { cities: this.cities, country: this.country, rivals: this.rivals, owned: this.producers }
  }

  /** Şube/pay/varlık/kademe değişti: önbellekleri geçersiz kıl. */
  private bumpCityVer(): void {
    this.cityVer++
    this.branchIdx = null
  }

  /** Sıralı şehir yolu (ev ülkesine göre). Kayıtta açık olup yolda olmayan şehirler sona eklenir. */
  cityPath(): CityMeta[] {
    const path = buildCityPath(this.country)
    const extra = this.cities.unlocked.filter((id) => !path.some((c) => c.id === id)).map((id) => cityMeta(id, this.country))
    return extra.length ? [...path, ...extra] : path
  }

  cityMetaOf(id: CityId): CityMeta {
    return cityMeta(id, this.country)
  }

  isCityUnlocked(id: CityId): boolean {
    return this.cities.unlocked.includes(id)
  }

  /** Yolda ilk kilitli şehir (yoksa null). */
  nextCityToUnlock(): CityMeta | null {
    return buildCityPath(this.country).find((c) => !this.cities.unlocked.includes(c.id)) ?? null
  }

  /**
   * Ana sayfa şehir hedefi: haritadaki toplam şehir, açılanlar ve sıradaki şehrin gerçek açılış koşullarındaki ilerleme
   * (para / itibar / önceki şehirde pay / halka arz; `cityUnlockStatus` ile aynı koşullar). Sayı UI'da yazılmaz.
   */
  cityGoal(): { owned: number; total: number; next: CityMeta | null; pct: number } {
    const path = buildCityPath(this.country)
    const owned = this.cities.unlocked.length
    const total = Math.max(path.length, owned)
    const next = this.nextCityToUnlock()
    let pct = 100
    if (next) {
      const reqs = this.cityUnlockStatus(next.id).reqs
      const sum = reqs.reduce((a, r) => a + (r.need > 0 ? Math.min(1, Math.max(0, r.have / r.need)) : 1), 0)
      pct = reqs.length > 0 ? Math.floor((sum / reqs.length) * 100) : 0
    }
    return { owned, total, next, pct }
  }

  private branchesByProducer(): Map<string, CityBranch[]> {
    if (!this.branchIdx) {
      const m = new Map<string, CityBranch[]>()
      for (const b of this.cities.branches ?? []) {
        const l = m.get(b.producerId)
        if (l) l.push(b)
        else m.set(b.producerId, [b])
      }
      this.branchIdx = m
    }
    return this.branchIdx
  }

  cityBranches(cityId: CityId): CityBranch[] {
    return (this.cities.branches ?? []).filter((b) => b.cityId === cityId)
  }

  branchOf(producerId: string, cityId: CityId): CityBranch | undefined {
    return this.branchesByProducer().get(producerId)?.find((b) => b.cityId === cityId)
  }

  /** Şehrin canlı payı (+ kazanılmış/etkin kademe ve bonus). `opt` hipotetik önizleme içindir. */
  cityShare(cityId: CityId, opt?: ShareOptions): ShareInfo & { earned: number; tier: number; bonus: number } {
    const info = computeShare(this.cityRt(), this.cityMetaOf(cityId), opt)
    const earned = this.cities.tiers?.[cityId] ?? 0
    const tier = effectiveTier(info.pct, earned)
    return { ...info, earned, tier, bonus: tierBonus(tier) }
  }

  /** Şehrin gelir bonusu (kademe) — önbellekli, gelir hattında kullanılır. */
  private cityBonusOf(cityId: CityId): number {
    // Uyku durumu (firma satıldı/geri alındı) da anahtarın parçası: birim sayısı değişince önbellek eskimez.
    const rel = this.rivals.map((r) => r.relation.charAt(0)).join('') + '|' + (this.cities.branches ?? []).map((b) => ((this.producers[b.producerId] ?? 0) > 0 ? '1' : '0')).join('')
    let c = this.cityBonusCache
    if (!c || c.ver !== this.cityVer || c.rel !== rel) {
      c = { ver: this.cityVer, rel, bonus: new Map() }
      this.cityBonusCache = c
    }
    let v = c.bonus.get(cityId)
    if (v === undefined) {
      const info = computeShare(this.cityRt(), this.cityMetaOf(cityId))
      v = tierBonus(effectiveTier(info.pct, this.cities.tiers?.[cityId] ?? 0))
      c.bonus.set(cityId, v)
    }
    return v
  }

  /** Bir firmanın tüm şubelerinin gelir çarpanı (1 + yumuşak sınırlı Σ pay). `producerIncomeFactors` 'branch' faktörü. */
  private branchMultFor(producerId: string): number {
    const list = this.branchesByProducer().get(producerId)
    if (!list || list.length === 0) return 1
    const def = PRODUCER_BY_ID.get(producerId)
    if (!def) return 1
    let sum = 0
    for (const b of list) sum += branchShareOf(this.cityMetaOf(b.cityId), def, b.level, this.cityBonusOf(b.cityId))
    return 1 + branchExtra(sum)
  }

  private inIncomeScope<T>(fn: () => T): T {
    if (this.incomeScopePassive !== null) return fn()
    this.incomeScopePassive = this.passiveMultiplier()
    try { return fn() } finally { this.incomeScopePassive = null }
  }

  /** Firmanın şubesiz günlük geliri (şube bedeli ve şube geliri bunun üzerinden). */
  firmIncomeNoBranch(def: ProducerDef): number {
    const inc = this.producerIncome(def)
    if (inc <= 0) return 0
    return inc / this.branchMultFor(def.id)
  }

  private noBranchIncomes(ids: Iterable<string>): Map<string, number> {
    return this.inIncomeScope(() => {
      const m = new Map<string, number>()
      for (const id of ids) {
        if (m.has(id)) continue
        const d = PRODUCER_BY_ID.get(id)
        m.set(id, d ? this.firmIncomeNoBranch(d) : 0)
      }
      return m
    })
  }

  /** Şube gelirinin tam hesabı (toplam + şehir kırılımı). `hypo` = hipotetik şube açma/yükseltme (önizleme). */
  private branchCalc(
    inc: Map<string, number>,
    hypo?: { producerId: string; cityId: CityId; toLevel: number; bonus: number },
  ): { total: number; byCity: Map<string, number> } {
    const bonusMemo = new Map<string, number>()
    const bonusOf = (c: CityId): number => {
      if (hypo && c === hypo.cityId) return hypo.bonus
      let v = bonusMemo.get(c)
      if (v === undefined) { v = this.cityBonusOf(c); bonusMemo.set(c, v) }
      return v
    }
    const byProducer = this.branchesByProducer()
    const pids = new Set<string>(byProducer.keys())
    if (hypo) pids.add(hypo.producerId)
    let total = 0
    const byCity = new Map<string, number>()
    for (const pid of pids) {
      const def = PRODUCER_BY_ID.get(pid)
      if (!def) continue
      const f = inc.get(pid) ?? 0
      let S = 0
      const parts: { cityId: string; s: number }[] = []
      let seen = false
      for (const b of byProducer.get(pid) ?? []) {
        let level = b.level
        if (hypo && hypo.producerId === pid && b.cityId === hypo.cityId) { level = hypo.toLevel; seen = true }
        const s = branchShareOf(this.cityMetaOf(b.cityId), def, level, bonusOf(b.cityId))
        S += s
        parts.push({ cityId: b.cityId, s })
      }
      if (hypo && hypo.producerId === pid && !seen) {
        const s = branchShareOf(this.cityMetaOf(hypo.cityId), def, hypo.toLevel, hypo.bonus)
        S += s
        parts.push({ cityId: hypo.cityId, s })
      }
      if (S <= 0) continue
      const extra = f * branchExtra(S)
      total += extra
      for (const p of parts) byCity.set(p.cityId, (byCity.get(p.cityId) ?? 0) + extra * p.s / S)
    }
    return { total, byCity }
  }

  private allBranchFirmIds(extra?: string): string[] {
    const ids = [...this.branchesByProducer().keys()]
    if (extra) ids.push(extra)
    return ids
  }

  /** Şubesiz günlük gelir tablosu: verilen firmalar + şubesi olan tüm firmalar (arayüzde çok önizleme için). */
  branchIncomeMap(ids: Iterable<string>): Map<string, number> {
    return this.noBranchIncomes([...ids, ...this.allBranchFirmIds()])
  }

  /** Bir şehirdeki şubelerden gelen günlük gelir (₺/gün). */
  cityBranchIncome(cityId: CityId): number {
    if (!(this.cities.branches ?? []).some((b) => b.cityId === cityId)) return 0
    return this.branchCalc(this.noBranchIncomes(this.allBranchFirmIds())).byCity.get(cityId) ?? 0
  }

  /** Şehir başına şube geliri (tek hesapla; harita kartları için). */
  cityBranchIncomes(): Map<string, number> {
    if ((this.cities.branches ?? []).length === 0) return new Map()
    return this.branchCalc(this.noBranchIncomes(this.allBranchFirmIds())).byCity
  }

  /** Tüm şubelerden gelen günlük gelir (₺/gün). */
  branchIncomeTotal(): number {
    if ((this.cities.branches ?? []).length === 0) return 0
    return this.branchCalc(this.noBranchIncomes(this.allBranchFirmIds())).total
  }

  /** Eski franchise'lardan gelen (korunan) global bonus oranı. */
  legacyFranchiseBonus(): number {
    return franchiseIncomeBonus(this.franchises)
  }

  /**
   * Şube önizlemesi (açma / yükseltme). Gösterilen bedel, gelir artışı ve pay değişimi motorun gerçekten uygulayacağı
   * sayılardır: gelir artışı = tüm şube gelirinin (kademe bonusu ve firma sınırı dahil) işlemden önce/sonra farkı.
   * `incIn` (ve `curTotalIn`) çok önizlemede yeniden hesaplamayı önler.
   */
  branchPreview(producerId: string, cityId: CityId, incIn?: Map<string, number>, curTotalIn?: number): BranchPreview {
    const def = PRODUCER_BY_ID.get(producerId)
    const owned = this.producers[producerId] ?? 0
    const base: BranchPreview = {
      status: 'ineligible', level: 0, toLevel: 1, cost: 0, gain: 0, pctFrom: 0, pctTo: 0, tierFrom: 0, tierTo: 0,
      payback: Infinity, owned, needUnits: BRANCH_MIN_UNITS, sector: false, afford: false,
    }
    if (!def || !branchEligible(def)) return base
    const meta = this.cityMetaOf(cityId)
    base.sector = branchSectorMatch(meta, def)
    if (!this.isCityUnlocked(cityId)) return { ...base, status: 'city_locked' }
    const cur = this.branchOf(producerId, cityId)
    const level = cur?.level ?? 0
    base.level = level
    base.toLevel = level + 1
    if (cur && level >= BRANCH_MAX_LEVEL) return { ...base, status: 'max', toLevel: level }
    if (!cur && owned < BRANCH_MIN_UNITS) return { ...base, status: 'need_units' }
    const inc = incIn ?? this.noBranchIncomes(this.allBranchFirmIds(producerId))
    const f = inc.get(producerId) ?? this.noBranchIncomes([producerId]).get(producerId) ?? 0
    const cost = level === 0 ? branchOpenCost(def, meta, f) : branchUpgradeCost(def, meta, f, level)!
    const wDelta = BRANCH_LEVEL_WEIGHT[level]! - (level > 0 ? BRANCH_LEVEL_WEIGHT[level - 1]! : 0)
    const now = this.cityShare(cityId)
    const after = computeShare(this.cityRt(), meta, { extraWeight: wDelta })
    const earnedAfter = Math.max(now.earned, tierOfPct(after.pct))
    const tierAfter = effectiveTier(after.pct, earnedAfter)
    const curTotal = curTotalIn ?? this.branchCalc(inc).total
    const nextTotal = this.branchCalc(inc, { producerId, cityId, toLevel: level + 1, bonus: tierBonus(tierAfter) }).total
    const gain = nextTotal - curTotal
    return {
      status: level === 0 ? 'open' : 'upgrade', level, toLevel: level + 1, cost, gain,
      pctFrom: now.pct, pctTo: after.pct, tierFrom: now.tier, tierTo: tierAfter,
      payback: gain > 0 ? cost / gain : Infinity, owned, needUnits: BRANCH_MIN_UNITS, sector: base.sector,
      afford: this.canAfford(cost),
    }
  }

  private chargeQuote(live: number, quote: number | undefined): number | null {
    if (quote === undefined) return live
    if (Math.abs(quote - live) > live * BRANCH_QUOTE_TOLERANCE) return null
    return quote
  }

  /** Şube aç. `quote` = düğmede gösterilen bedel (canlı bedel %5'ten fazla saparsa işlem yapılmaz). */
  openBranch(producerId: string, cityId: CityId, quote?: number): boolean {
    const pv = this.branchPreview(producerId, cityId)
    if (pv.status !== 'open') return false
    const cost = this.chargeQuote(pv.cost, quote)
    if (cost === null || !this.canAfford(cost)) return false
    const def = PRODUCER_BY_ID.get(producerId)!
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'branch', firm: producerId, city: cityId } })
    const brs = this.cities.branches ?? (this.cities.branches = [])
    brs.push({ producerId, cityId, level: 1, openedDay: gameDay(this.gameTimeMs) })
    this.bumpCityVer()
    this.logCity('branch', cityId, { producerId, n: 1 })
    this.addGazette(fmt('city2_gz_branch', { name: this.playerName.trim() || 'Baron', city: cityLabel(cityId), firm: producerName(def) }), 'player')
    this.syncCityTier(cityId)
    this.emit({ type: 'money_changed' })
    return true
  }

  /** Şubeyi bir seviye yükselt (en çok 3). */
  upgradeBranch(producerId: string, cityId: CityId, quote?: number): boolean {
    const pv = this.branchPreview(producerId, cityId)
    if (pv.status !== 'upgrade') return false
    const cost = this.chargeQuote(pv.cost, quote)
    if (cost === null || !this.canAfford(cost)) return false
    const def = PRODUCER_BY_ID.get(producerId)!
    const b = this.branchOf(producerId, cityId)!
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'branch_upgrade', firm: producerId, city: cityId, level: b.level + 1 } })
    b.level += 1
    this.bumpCityVer()
    this.logCity('upgrade', cityId, { producerId, n: b.level })
    this.addGazette(fmt('city2_gz_upgrade', { name: this.playerName.trim() || 'Baron', city: cityLabel(cityId), firm: producerName(def), level: b.level }), 'player')
    this.syncCityTier(cityId)
    this.emit({ type: 'money_changed' })
    return true
  }

  private logCity(kind: CityLogKind, cityId: CityId, extra: { producerId?: string; rivalId?: string; n?: number } = {}): void {
    const log = this.cities.log ?? (this.cities.log = [])
    const e: CityLogEntry = { day: gameDay(this.gameTimeMs), cityId, kind, ...extra }
    log.push(e)
    if (log.length > CITY_LOG_MAX) log.splice(0, log.length - CITY_LOG_MAX)
  }

  /** Şehrin son olayları (en yeni önce). */
  cityLog(cityId: CityId, limit = 8): CityLogEntry[] {
    return (this.cities.log ?? []).filter((e) => e.cityId === cityId).slice(-limit).reverse()
  }

  /** Kazanılmış kademeyi günceller (yükselirse haber + rakip kırgınlığı; çok düşerse histerezisle indirir). */
  private syncCityTier(cityId: CityId): void {
    if (!this.isCityUnlocked(cityId)) return
    const tiers = this.cities.tiers ?? (this.cities.tiers = {})
    const earned = tiers[cityId] ?? 0
    const info = computeShare(this.cityRt(), this.cityMetaOf(cityId))
    const live = tierOfPct(info.pct)
    if (live > earned) {
      tiers[cityId] = live
      this.bumpCityVer()
      this.logCity('tier', cityId, { n: live })
      const who = this.playerName.trim() || 'Baron'
      this.addGazette(fmt(live >= 2 ? 'city2_gz_leader' : 'city2_gz_tier', { name: who, city: cityLabel(cityId), pct: TIER_PCT[live - 1]! }), 'player')
      for (const rv of this.cityMetaOf(cityId).rivals) {
        const st = this.rivals.find((r) => r.id === rv.id)
        if (st && st.relation !== 'allied' && st.relation !== 'merged' && st.relation !== 'bankrupt' && !(this.cities.taken?.[cityId] ?? []).includes(rv.id)) {
          st.attitude = Math.max(-100, st.attitude - 4)
        }
      }
    } else if (earned > live && info.pct < TIER_PCT[earned - 1]! - TIER_HYSTERESIS) {
      tiers[cityId] = live
      this.bumpCityVer()
    }
  }

  /** Günlük: rakip varlığı sakinleşir (günde %2,5), kademeler eşitlenir. */
  private tickCities(): void {
    const pres = this.cities.presence
    let changed = false
    if (pres) {
      for (const cityId of Object.keys(pres)) {
        const row = pres[cityId]!
        for (const rid of Object.keys(row)) {
          const m = row[rid]!
          const n = m + (1 - m) * PRESENCE_RELAX_PER_DAY
          if (Math.abs(1 - n) < 0.004) delete row[rid]
          else row[rid] = n
          changed = true
        }
        if (Object.keys(row).length === 0) delete pres[cityId]
      }
    }
    if (changed) this.bumpCityVer()
    for (const id of this.cities.unlocked) this.syncCityTier(id)
  }

  private setPresence(cityId: CityId, rivalId: string, m: number): void {
    const pres = this.cities.presence ?? (this.cities.presence = {})
    const row = pres[cityId] ?? (pres[cityId] = {})
    const v = Math.min(PRESENCE_MAX, Math.max(PRESENCE_MIN, m))
    if (Math.abs(v - 1) < 0.004) delete row[rivalId]
    else row[rivalId] = v
    this.bumpCityVer()
  }

  /** Açık şehirlerde bu rakibin bulunduğu olanlar (devralınmamış). */
  private citiesWithRival(rivalId: string): CityMeta[] {
    return this.cities.unlocked
      .map((id) => this.cityMetaOf(id))
      .filter((m) => m.rivals.some((r) => r.id === rivalId) && !(this.cities.taken?.[m.id] ?? []).includes(rivalId))
  }

  /** Lobi etkisi: rakibin her açık şehirdeki varlık çarpanı düşer (sınırlı, kendiliğinden toparlanır). */
  rivalLobbyPresenceDrop(): number {
    return hasMechanic(this.victoryMechanics, 'global_lobby') ? LOBBY_PRESENCE_DROP + 0.05 : LOBBY_PRESENCE_DROP
  }

  /** Bir rakip eyleminin açık şehirlerdeki pay etkisi (önizleme; uygulanan etkiyle aynı hesap). */
  rivalCityImpact(rivalId: string, action: 'lobby' | 'coop' | 'merge'): { cityId: CityId; from: number; to: number }[] {
    const rival = this.rivals.find((r) => r.id === rivalId)
    if (!rival) return []
    const out: { cityId: CityId; from: number; to: number }[] = []
    for (const meta of this.citiesWithRival(rivalId)) {
      const from = computeShare(this.cityRt(), meta).pct
      let opt: ShareOptions
      if (action === 'lobby') opt = { mods: { [rivalId]: presenceMod(this.cities, meta.id, rivalId) - this.rivalLobbyPresenceDrop() } }
      else if (action === 'coop') opt = { mods: { [rivalId]: presenceMod(this.cities, meta.id, rivalId) - COOP_PRESENCE_DROP }, relations: { [rivalId]: rival.attitude + 15 > 40 ? 'allied' : rival.relation } }
      else opt = { relations: { [rivalId]: 'merged' } }
      const to = computeShare(this.cityRt(), meta, opt).pct
      out.push({ cityId: meta.id, from, to })
    }
    return out.sort((a, b) => (b.to - b.from) - (a.to - a.from))
  }

  /** Rakip eyleminden önce/sonra pay farkını şehir günlüğüne yazar. */
  private logRivalEffect(kind: CityLogKind, rivalId: string, before: Map<string, number>): void {
    for (const meta of this.citiesWithRival(rivalId)) {
      const was = before.get(meta.id)
      const now = computeShare(this.cityRt(), meta).pct
      if (was !== undefined && now !== was) this.logCity(kind, meta.id, { rivalId, n: now })
      this.syncCityTier(meta.id)
    }
  }

  private sharesOfRivalCities(rivalId: string): Map<string, number> {
    const m = new Map<string, number>()
    for (const meta of this.citiesWithRival(rivalId)) m.set(meta.id, computeShare(this.cityRt(), meta).pct)
    return m
  }

  /** Şehirde yerel rakibi devral (kademe 3 = %75 gerekir). Kalıcı: rakibin o şehirdeki varlığı sıfırlanır. */
  takeoverStatus(cityId: CityId, rivalId: string): { available: boolean; reason: 'tier' | 'gone' | 'rival' | null; cost: number; from: number; to: number } {
    const meta = this.cityMetaOf(cityId)
    const rival = this.rivals.find((r) => r.id === rivalId)
    const cost = rival ? Math.max(1, Math.floor(rival.netWorth * TAKEOVER_COST_FACTOR)) : 0
    const info = this.cityShare(cityId)
    const to = computeShare(this.cityRt(), meta, { takeover: rivalId }).pct
    if (!rival || !meta.rivals.some((r) => r.id === rivalId)) return { available: false, reason: 'rival', cost, from: info.pct, to }
    const gone = (this.cities.taken?.[cityId] ?? []).includes(rivalId) || rival.relation === 'merged'
    if (gone) return { available: false, reason: 'gone', cost, from: info.pct, to }
    if (info.tier < 3) return { available: false, reason: 'tier', cost, from: info.pct, to }
    return { available: true, reason: null, cost, from: info.pct, to }
  }

  takeoverRivalInCity(cityId: CityId, rivalId: string, quote?: number): boolean {
    const st = this.takeoverStatus(cityId, rivalId)
    if (!st.available) return false
    const cost = this.chargeQuote(st.cost, quote)
    if (cost === null || !this.canAfford(cost)) return false
    const rival = this.rivals.find((r) => r.id === rivalId)!
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'city_takeover', city: cityId, rival: rivalId } })
    const taken = this.cities.taken ?? (this.cities.taken = {})
    ;(taken[cityId] ?? (taken[cityId] = [])).push(rivalId)
    rival.attitude = Math.max(-100, rival.attitude - 8)
    this.bumpCityVer()
    this.logCity('takeover', cityId, { rivalId, n: computeShare(this.cityRt(), this.cityMetaOf(cityId)).pct })
    this.addGazette(fmt('city2_gz_takeover', { name: this.playerName.trim() || 'Baron', city: cityLabel(cityId), rival: rival.name }), 'player')
    this.syncCityTier(cityId)
    this.emit({ type: 'money_changed' })
    return true
  }

  /**
   * Rakip karşı hamlesi: olay (business_competition) bir şehre bağlanır — oyuncunun en yüksek paylı (≥ %25) açık
   * şehrinde bu rakibin varlığı sınırlı bir miktar artar. Şube kaybı yok; varlık kendiliğinden sakinleşir.
   */
  private attachCityCounter(event: RivalEvent): void {
    if (event.kind !== 'business_competition') return
    const rival = this.rivals.find((r) => r.id === event.rivalId)
    if (!rival || rival.relation === 'allied') return
    let best: { meta: CityMeta; pct: number } | null = null
    for (const meta of this.citiesWithRival(rival.id)) {
      const pct = computeShare(this.cityRt(), meta).pct
      if (pct >= TIER_PCT[0]! && (!best || pct > best.pct)) best = { meta, pct }
    }
    if (!best) return
    event.cityId = best.meta.id
    this.setPresence(best.meta.id, rival.id, presenceMod(this.cities, best.meta.id, rival.id) + COUNTER_BUMP)
    this.logCity('counter', best.meta.id, { rivalId: rival.id, n: computeShare(this.cityRt(), best.meta).pct })
    this.addGazette(fmt('city2_gz_counter', { rival: rival.name, city: cityLabel(best.meta.id) }), 'rival')
  }

  /** Rakip olayının şehir etkisi: seçilen cevaba göre şehirdeki payın şimdiki → sonraki değeri (null = cevapsız). */
  rivalEventCityEffect(eventId: string, responseId: string | null): { cityId: CityId; from: number; to: number } | null {
    const ev = this.activeRivalEvents.find((e) => e.id === eventId)
    if (!ev?.cityId) return null
    const cityId = ev.cityId as CityId
    const meta = this.cityMetaOf(cityId)
    const from = computeShare(this.cityRt(), meta).pct
    let opt: ShareOptions = {}
    const m = presenceMod(this.cities, cityId, ev.rivalId)
    if (responseId === 'price_war') opt = { mods: { [ev.rivalId]: 0.8 } }
    else if (responseId === 'differentiate' || responseId === 'legal') opt = { mods: { [ev.rivalId]: Math.min(1, m) } }
    else if (responseId === 'buy_out') opt = { relations: { [ev.rivalId]: 'merged' } }
    return { cityId, from, to: computeShare(this.cityRt(), meta, opt).pct }
  }

  /** Cevap verilen şehir olayının şehirdeki etkisini uygular (resolveRivalEvent çağırır). */
  private applyCityEventResponse(ev: RivalEvent, responseId: string): void {
    if (!ev.cityId) return
    const cityId = ev.cityId as CityId
    const m = presenceMod(this.cities, cityId, ev.rivalId)
    if (responseId === 'price_war') this.setPresence(cityId, ev.rivalId, 0.8)
    else if (responseId === 'differentiate' || responseId === 'legal') this.setPresence(cityId, ev.rivalId, Math.min(1, m))
    else if (responseId === 'buy_out') this.setPresence(cityId, ev.rivalId, 1)
    this.logCity('handled', cityId, { rivalId: ev.rivalId, n: computeShare(this.cityRt(), this.cityMetaOf(cityId)).pct })
    this.syncCityTier(cityId)
  }

  /**
   * Şehir açma koşulları (para + itibar [+ IPO] + yolda önceki şehirde pay). `money` verilirse o tutar sayılır.
   */
  /** Şehir açılış bedeli: sabit taban ile günlük gelirin birkaç günü arasında büyük olan (iki basamağa yukarı yuvarlanır). */
  cityUnlockCost(meta: CityMeta): number {
    if (meta.costDays <= 0) return meta.unlockCost
    const raw = Math.max(meta.unlockCost, meta.costDays * this.incomePerDay())
    const p = Math.pow(10, Math.max(0, Math.floor(Math.log10(raw)) - 1))
    return Math.ceil(raw / p) * p
  }

  cityUnlockStatus(id: CityId, money = this.money): CityUnlockStatus {
    const meta = this.cityMetaOf(id)
    const cost = this.cityUnlockCost(meta)
    const unlocked = this.isCityUnlocked(id)
    const reqs: CityReq[] = []
    if (meta.prev) {
      const prevOpen = this.isCityUnlocked(meta.prev)
      if (!prevOpen) {
        reqs.push({ kind: 'order', have: 0, need: 1, ok: false, cityId: meta.prev })
      } else if (meta.gateTier > 0) {
        const sh = this.cityShare(meta.prev)
        const need = TIER_PCT[meta.gateTier - 1]!
        reqs.push({ kind: 'share', have: sh.pct, need, ok: Math.max(sh.earned, tierOfPct(sh.pct)) >= meta.gateTier, cityId: meta.prev })
      }
    }
    reqs.push({ kind: 'money', have: money, need: cost, ok: money >= cost })
    reqs.push({ kind: 'rep', have: this.reputation, need: meta.repReq, ok: this.reputation >= meta.repReq })
    if (meta.ipoReq > 0) reqs.push({ kind: 'ipo', have: this.ipoCount, need: meta.ipoReq, ok: this.ipoCount >= meta.ipoReq })
    return { unlocked, ok: !unlocked && reqs.every((r) => r.ok), cost, reqs }
  }

  /** `quote` = düğmede gösterilen bedel (canlı bedel %5'ten fazla saparsa işlem yapılmaz; gösterilen tutar tahsil edilir). */
  unlockCity(id: CityId, quote?: number): boolean {
    this.ensureDailyPlan()
    const st = this.cityUnlockStatus(id)
    if (!st.ok) return false
    const meta = this.cityMetaOf(id)
    const cost = this.chargeQuote(st.cost, quote)
    if (cost === null || !this.canAfford(cost)) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'city_unlock', id } })
    this.cities.unlocked.push(id)
    this.cities.cityReputation[id] = Math.max(meta.repReq, 40)
    ;(this.cities.tiers ?? (this.cities.tiers = {}))[id] = 0
    this.bumpCityVer()
    this.logCity('open', id)
    this.addGazette(fmt('gz_city_conquered', { who: this.playerName.trim() || 'Baron', city: cityLabel(id) }), 'player')
    this.emit({ type: 'money_changed' })
    this.recordDailyEvent('city_unlocked')
    return true
  }

  setActiveCity(id: CityId): boolean {
    if (!this.cities.unlocked.includes(id)) return false
    this.cities.activeCity = id
    return true
  }

  /** Bir şehirde hedef pay yüzdesine ulaşmak için gereken ek L1 şube sayısı (şube açılabilir firma sayısıyla sınırlı). */
  private branchStepFor(meta: CityMeta, tier: 1 | 2 | 3): CityStep {
    const target = TIER_PCT[tier - 1]!
    let n = 0
    while (n < 80 && computeShare(this.cityRt(), meta, { extraWeight: n * BRANCH_LEVEL_WEIGHT[0]! }).pct < target) n++
    const avail = Object.keys(this.producers).filter((pid) => {
      const d = PRODUCER_BY_ID.get(pid)
      return !!d && branchEligible(d) && (this.producers[pid] ?? 0) >= BRANCH_MIN_UNITS && !this.branchOf(pid, meta.id)
    }).length
    if (n <= avail) return { kind: 'branches', cityId: meta.id, n, targetPct: target, pct: this.cityShare(meta.id).pct }
    return { kind: 'firms', cityId: meta.id, more: n - avail, targetPct: target, pct: this.cityShare(meta.id).pct }
  }

  /** Haritanın tek net "sıradaki adımı". */
  cityNextStep(): CityStep {
    const next = this.nextCityToUnlock()
    if (!next) {
      const f = buildCityPath(this.country).find((c) => this.cityShare(c.id).tier < 2)
      return f ? this.branchStepFor(f, 2) : { kind: 'done' }
    }
    const st = this.cityUnlockStatus(next.id)
    if (st.ok) return { kind: 'unlock', cityId: next.id, cost: st.cost }
    const order = st.reqs.find((r) => r.kind === 'order' && !r.ok)
    if (order?.cityId) {
      const pm = this.cityMetaOf(order.cityId)
      return { kind: 'order', cityId: next.id, prevId: pm.id }
    }
    const share = st.reqs.find((r) => r.kind === 'share' && !r.ok)
    if (share?.cityId) return this.branchStepFor(this.cityMetaOf(share.cityId), next.gateTier === 2 ? 2 : 1)
    const money = st.reqs.find((r) => r.kind === 'money' && !r.ok)
    if (money) return { kind: 'save', cityId: next.id, missing: money.need - money.have }
    const rep = st.reqs.find((r) => r.kind === 'rep' && !r.ok)
    if (rep) return { kind: 'rep', cityId: next.id, need: rep.need, have: Math.floor(rep.have) }
    const ipo = st.reqs.find((r) => r.kind === 'ipo' && !r.ok)
    return { kind: 'ipo', cityId: next.id, need: ipo?.need ?? 1, have: ipo?.have ?? 0 }
  }

  /**
   * En iyi şube hamlesi (açma/yükseltme): geri ödeme ≤ `maxPayback` gün, gelir artışı toplam gelirin ≥ %2'si.
   * `affordableOnly` false ise bütçeye bakmaz (koç "biriktir" satırı için).
   */
  bestBranchMove(maxPayback = ATTENTION_BRANCH_MAX_PAYBACK_DAYS, affordableOnly = true, minGain = ATTENTION_BRANCH_MIN_INCOME_GAIN): (BranchPreview & { producerId: string; cityId: CityId }) | null {
    const open = this.cities.unlocked
    if (open.length === 0) return null
    const perDay = Math.max(1, this.incomePerDay())
    const pids = Object.keys(this.producers).filter((pid) => {
      const d = PRODUCER_BY_ID.get(pid)
      return !!d && branchEligible(d) && (this.producers[pid] ?? 0) >= BRANCH_MIN_UNITS
    })
    if (pids.length === 0) return null
    const inc = this.noBranchIncomes([...pids, ...this.branchesByProducer().keys()])
    // Aşama 1: ucuz tahmin (sınır/kademe etkisi yok) ile adayları sırala; Aşama 2: en iyi birkaçı tam hesapla.
    const cand: { pid: string; cityId: CityId; est: number }[] = []
    // Firma başına mevcut Σpay (yumuşak sınır doygunluğu): doymuş firmaların ucuz ama değersiz hamleleri sıralamayı doldurmasın.
    const curS = new Map<string, number>()
    for (const [pid, list] of this.branchesByProducer()) {
      const d = PRODUCER_BY_ID.get(pid)
      if (!d) continue
      let sS = 0
      for (const b of list) sS += branchShareOf(this.cityMetaOf(b.cityId), d, b.level, this.cityBonusOf(b.cityId))
      curS.set(pid, sS)
    }
    for (const cityId of open) {
      const meta = this.cityMetaOf(cityId)
      const bonus = this.cityBonusOf(cityId)
      for (const pid of pids) {
        const def = PRODUCER_BY_ID.get(pid)!
        const cur = this.branchOf(pid, cityId)
        const level = cur?.level ?? 0
        if (level >= BRANCH_MAX_LEVEL) continue
        const f = inc.get(pid) ?? 0
        if (f <= 0) continue
        const cost = level === 0 ? branchOpenCost(def, meta, f) : branchUpgradeCost(def, meta, f, level)!
        if (affordableOnly && !this.canAfford(cost)) continue
        const dS = branchShareOf(meta, def, level + 1, bonus) - (level > 0 ? branchShareOf(meta, def, level, bonus) : 0)
        const S0 = curS.get(pid) ?? 0
        const gain = f * (branchExtra(S0 + dS) - branchExtra(S0))
        if (gain <= 0) continue
        cand.push({ pid, cityId, est: cost / gain })
      }
    }
    if (cand.length === 0) return null
    cand.sort((a, b) => a.est - b.est)
    const curTotal = this.branchCalc(inc).total
    let best: (BranchPreview & { producerId: string; cityId: CityId }) | null = null
    for (const c of cand.slice(0, 6)) {
      const pv = this.branchPreview(c.pid, c.cityId, inc, curTotal)
      if ((pv.status !== 'open' && pv.status !== 'upgrade') || pv.gain <= 0) continue
      if (affordableOnly && !pv.afford) continue
      if (pv.payback > maxPayback || pv.gain / perDay < minGain) continue
      if (!best || pv.payback < best.payback) best = { ...pv, producerId: c.pid, cityId: c.cityId }
    }
    return best
  }

  /**
   * Sıradaki şehri açmanın GERÇEK geri dönüşü (koçun karşılaştırması için): açılış bedeli + o şehirdeki en iyi ilk şubenin
   * bedeli, o şubenin günlük gelir artışına bölünür. Şehir açılmışçasına hesaplanır (geçici, geri alınır; durum değişmez).
   * Şehir sırası/itibar/pay/halka arz koşullarından biri sağlanmıyorsa null (yalnız para eksik olabilir).
   */
  cityUnlockMove(): { cityId: CityId; unlockCost: number; branchCost: number; gain: number; payback: number } | null {
    const next = this.nextCityToUnlock()
    if (!next) return null
    const st = this.cityUnlockStatus(next.id)
    if (!st.reqs.every((r) => r.kind === 'money' || r.ok)) return null
    const pids = Object.keys(this.producers).filter((pid) => {
      const d = PRODUCER_BY_ID.get(pid)
      return !!d && branchEligible(d) && (this.producers[pid] ?? 0) >= BRANCH_MIN_UNITS
    })
    if (pids.length === 0) return null
    this.cities.unlocked.push(next.id)
    this.bumpCityVer()
    try {
      const inc = this.noBranchIncomes([...pids, ...this.branchesByProducer().keys()])
      const curTotal = this.branchCalc(inc).total
      // Açılışın potansiyeli: o şehirde AÇILABİLEN tüm ilk şubelerin toplamı (bir parti hamlesi olarak tek dokunuşta yapılabilir).
      let cost = 0
      let gain = 0
      for (const pid of pids) {
        const pv = this.branchPreview(pid, next.id, inc, curTotal)
        if (pv.status !== 'open' || !(pv.gain > 0)) continue
        cost += pv.cost; gain += pv.gain
      }
      if (!(gain > 0)) return null
      return { cityId: next.id, unlockCost: st.cost, branchCost: cost, gain, payback: (st.cost + cost) / gain }
    } finally {
      this.cities.unlocked.pop()
      this.bumpCityVer()
    }
  }

  /** Eski franchise kayıtlarını şubeye çevirir (kayıt yüklenirken bir kez). */
  private normalizeCities(): void {
    const c = this.cities
    if (!Array.isArray(c.unlocked) || c.unlocked.length === 0) c.unlocked = ['istanbul']
    if (!c.unlocked.includes('istanbul')) c.unlocked.unshift('istanbul')
    if (!c.unlocked.includes(c.activeCity)) c.activeCity = c.unlocked[0]!
    c.cityReputation = c.cityReputation ?? ({} as Record<CityId, number>)
    c.branches = (c.branches ?? []).filter((b) => PRODUCER_BY_ID.has(b.producerId)).map((b) => ({ ...b, level: Math.min(BRANCH_MAX_LEVEL, Math.max(1, Math.floor(b.level || 1))) }))
    c.presence = c.presence ?? {}
    c.taken = c.taken ?? {}
    c.tiers = c.tiers ?? {}
    c.log = c.log ?? []
    if (!c.migrated) {
      const day = gameDay(this.gameTimeMs)
      for (const f of this.franchises ?? []) {
        if (c.branches.some((b) => b.producerId === f.producerId && b.cityId === f.city)) continue
        c.branches.push({ producerId: f.producerId, cityId: f.city, level: 1, openedDay: f.openedGameDay ?? day })
        if (!c.unlocked.includes(f.city)) c.unlocked.push(f.city)
      }
      c.migrated = true
    }
    // Kademeler açık şehirlerin canlı payına eşitlenir (eski kayıtta şube-pay yoktu).
    this.bumpCityVer()
    for (const id of c.unlocked) {
      const info = computeShare(this.cityRt(), this.cityMetaOf(id))
      c.tiers[id] = Math.max(c.tiers[id] ?? 0, tierOfPct(info.pct))
    }
    this.bumpCityVer()
  }

  hireTorpil(id: TorpilId): boolean {
    const contact = this.torpil.find((t) => t.id === id)
    const def = torpilDef(id)
    if (!contact || contact.active || !this.canAfford(def.hireCost)) return false
    this.debitMoney(def.hireCost, { source: 'expense', metadata: { kind: 'torpil_hire', id } })
    contact.active = true
    contact.lastGiftGameDay = gameDay(this.gameTimeMs)
    this.addGazette(fmt('gz_torpil_joined', { name: def.name }), 'player')
    this.emit({ type: 'money_changed' })
    return true
  }

  payTorpilGift(id: TorpilId): boolean {
    const contact = this.torpil.find((t) => t.id === id)
    const def = torpilDef(id)
    if (!contact?.active || !contact.giftDue || !this.canAfford(def.giftCost)) return false
    this.debitMoney(def.giftCost, { source: 'expense', metadata: { kind: 'torpil_gift', id } })
    contact.giftDue = false
    contact.lastGiftGameDay = gameDay(this.gameTimeMs)
    this.emit({ type: 'money_changed' })
    return true
  }

  private tickTorpilGifts(day: number): void {
    for (const t of this.torpil) {
      if (!t.active) continue
      const def = torpilDef(t.id)
      if (day - t.lastGiftGameDay >= def.giftIntervalDays) {
        t.giftDue = true
      }
    }
  }

  /** IPO2: teknoloji eskimesi ve modernizasyon kaldırıldı (sıfırlama olmayınca haksız bir vergiydi). Eski çağrılar etkisizdir. */
  modernizeProducer(_id: string): boolean {
    return false
  }

  obsolescenceLabel(_producerId: string): string | null {
    return null
  }

  private maybeNaturalDisaster(day: number): void {
    if (day - this.lastDisasterGameDay < 90) return
    if (Math.random() > 0.02) return
    const disaster = pickDisaster(this.cities.activeCity)
    if (!disaster) return
    this.lastDisasterGameDay = day
    const insured = this.insurance.business
    // ENG-11: zarar eldeki nakitle sınırlı; haber/olay gerçekten kesilen tutarı göstersin.
    // H3-09: kayıp nakdin %40'ını ve günlük gelirin ~3 katını aşmaz; sigortalıysa kayıp 0, `covered` = karşılanan tutar.
    const damage = Math.min(disasterDamage(disaster.baseDamage, this.incomePerDay(), insured, this.money), Math.floor(Math.max(0, this.money)))
    const covered = insured ? Math.min(disasterRawLoss(disaster.baseDamage, this.incomePerDay()), Math.floor(Math.max(0, this.money) * DISASTER_MAX_CASH_SHARE)) : 0
    if (damage > 0) {
      this.debitMoney(damage, { source: 'expense', metadata: { kind: 'disaster' } })
    }
    const hitCity = cityLabel(this.cities.activeCity)
    const disasterTitle = requiredDomainText(`disaster_${disaster.id}_title`)
    this.addGazette(
      insured
        ? fmt('gz_disaster_insured', { emoji: disaster.emoji, title: disasterTitle, city: hitCity })
        : fmt('gz_disaster', { emoji: disaster.emoji, title: disasterTitle, city: hitCity, damage: formatMoney(damage) }),
      'crisis',
    )
    this.emit({
      type: 'disaster_hit',
      title: disasterTitle,
      emoji: disaster.emoji,
      city: hitCity,
      damage,
      loss: damage,
      covered,
      insured,
    })
  }

  isCrisisActive(): boolean {
    return this.activeCrisis !== null && !this.activeCrisis.resolved
  }

  /** ENG3-06: başarı denetimi bağlamı (checkAchievements ve achievementPayoutIfEarned aynısını kullanır). */
  private achievementContext(): AchievementContext {
      return {
        totalEarned: this.totalEarned,
        totalClicks: this.totalClicks,
        comboBest: this.comboBest,
        prestigePoints: this.prestigePoints,
        producers: this.producers,
        achievements: this.achievements,
        lifetimePrestige: this.lifetimePrestige,
        lifetimeTotalEarned: this.lifetimeTotalEarned,
        ipoCount: this.ipoCount,
        managers: { ...this.managers, ...Object.fromEntries(Object.keys(this.firmManagerAssignments).map((k) => [k, true])) },
        stockShares: totalShares(this.stock),
        weeklyClaimed: this.weekly.claimed,
        seasonTier: currentTier(this.season.xp),
        prestigeTreeCount: ownedNodeCount(this.prestigeTree),
        stockTickerCount: ownedTickerCount(this.stock),
        nightEarnings: this.nightEarningsSession,
        managerAutoBuyCount: Object.entries(this.managerAutoBuy).filter(([id, on]) => on && this.canAutoBuyFirm(id)).length, // ENG2-02: gerçek açık auto-buy sayısı
        dailyStreak: this.dailyStreak,
        comebackClaimed: this.comebackClaimed,
        heatSurvived: this.heatSurvived,
        unlockedThemes: [...this.unlockedThemes],
        undergroundLawyerUsed: this.undergroundLawyerUsed,
        dynastyMarried: !!this.dynasty.spouseName,
        advisorBuys: this.advisorBuys,
        // Kariyer başarıları (İşe Giriş, Yükselen Çalışan, Girişimci): bağlam eskiden bunları hiç vermiyordu → hiçbir zaman açılmıyordu.
        hasJob: this.career.jobId != null,
        careerLevel: this.career.level,
        isEntrepreneur: this.career.isEntrepreneur,
      }
  }

  /**
   * ENG3-06 (salt okunur): bir talep `extraMoney` nakit verdiğinde (ve bayrakları `flags` ile değiştiğinde) o an
   * açılacak başarıların ödenecek toplamı (achievementPayout ile sınırlı). Durumu değiştirmez; ödül kartı
   * "ödül ₺X + başarı ₺Y" gösterebilsin diye. countsAsEarned=false: nakit kazanç sayılmaz (ör. çevrimdışı ödül).
   */
  achievementPayoutIfEarned(extraMoney: number, opts: { countsAsEarned?: boolean; flags?: Partial<AchievementContext> } = {}): number {
    const base = this.achievementContext()
    const earned = opts.countsAsEarned === false ? 0 : Math.max(0, extraMoney)
    const ctx: AchievementContext = { ...base, totalEarned: base.totalEarned + earned, lifetimeTotalEarned: base.lifetimeTotalEarned + earned, ...(opts.flags ?? {}) }
    const newOnes = checkNewAchievements(ctx)
    if (newOnes.length === 0) return 0
    const dayIncome = this.dailySettlementBreakdown().total
    return newOnes.reduce((s, a) => s + achievementPayout(a.reward, dayIncome), 0)
  }

  private checkAchievements(): void {
    if (this._checkingAchievements) return
    this._checkingAchievements = true
    // perf: başarı ödülleri tek seferde birikir (harcama yok, net değer yalnız artar); zirve izleme döngü sonunda bir kez yapılır.
    this.peakTrackingDeferred = true
    try {
      const ctx = this.achievementContext()
      const newOnes = checkNewAchievements(ctx)
      // Ödül, açıldığı andaki günlük net gelire göre sınırlanır (achievementPayout); ödenen tutar olayla birlikte gider.
      const dayIncome = newOnes.length > 0 ? this.dailySettlementBreakdown().total : 0
      for (const a of newOnes) {
        this.achievements.add(a.id)
        const pay = achievementPayout(a.reward, dayIncome)
        this.achievementPaidTotal += pay
        this.creditMoney(pay, { source: 'achievement_reward', countsAsEarned: false, metadata: { id: a.id } })
        // Ödül etiketinde yazan itibar / kariyer XP'si (para ödülü 0 olan başarılar yalnız bunu verir): gösterilen = verilen.
        if (a.rewardReputation) this.reputation = Math.min(100, this.reputation + a.rewardReputation)
        if (a.rewardCareerXp) this.addCareerXp(a.rewardCareerXp)
        this.emit({ type: 'achievement', def: a, payout: pay })
      }
    } finally {
      this._checkingAchievements = false
      this.peakTrackingDeferred = false
      this.trackBaronPeak()
    }
  }

  // ── Kariyer metodları ──────────────────────────────────────────────────────

  /** Kariyer XP'si ekler (seviye atlama aksiyonlardakiyle aynı döngü). İşsiz ya da girişimciyse yok sayılır. */
  private addCareerXp(amount: number): void {
    if (!(amount > 0) || this.career.jobId == null || this.career.isEntrepreneur) return
    this.career.xp += amount
    while (this.career.xp >= this.career.xpToNext && this.career.level < 10) {
      this.career.xp -= this.career.xpToNext
      this.career.level++
      this.career.xpToNext = careerXpToNextLevel(this.career.level)
    }
  }

  private careerEligibilityContext(): { totalEarned: number; characterBackgroundId: CharacterBackgroundId | null } {
    return {
      totalEarned: this.totalEarned,
      characterBackgroundId: this.characterBackground ?? this.career.backgroundId ?? null,
    }
  }

  private careerJobChangeResult(
    ok: boolean,
    code: CareerJobChangeResult['code'],
    previousJobId: CareerJobId | null,
    currentJobId: CareerJobId | null,
    missingRequirements: CareerJobChangeResult['missingRequirements'] = [],
  ): CareerJobChangeResult {
    return {
      ok,
      code,
      previousJobId,
      currentJobId,
      jobId: currentJobId,
      missingRequirements,
      messageKey: `career_job_${code}`,
    }
  }

  careerJobEligibility(jobId: CareerJobId): CareerJobEligibility {
    return careerJobEligibility(this.career, jobId, this.careerEligibilityContext())
  }

  setCareerJob(jobId: CareerJobId | null): CareerJobChangeResult {
    if (jobId === null) return this.leaveCareerJob()
    const prevJobId = this.career.jobId
    if (!isCareerJobId(jobId)) {
      return this.careerJobChangeResult(false, 'job_not_found', prevJobId, prevJobId)
    }
    // ENG2-03: girişimci moduyla eski iş kaydı (jobId) saklı kalır; aynı işe DÖNÜŞ geçerlidir.
    if (prevJobId === jobId && !this.career.isEntrepreneur) {
      return this.careerJobChangeResult(false, 'same_job', prevJobId, prevJobId)
    }
    const eligibility = this.careerJobEligibility(jobId)
    if (!eligibility.eligible) {
      return this.careerJobChangeResult(false, 'requirements_not_met', prevJobId, prevJobId, eligibility.missingRequirements)
    }
    this.ensureDailyPlan()
    ensureCareerDay(this.career, gameDay(this.gameTimeMs))
    this.career.jobId = jobId
    this.career.isEntrepreneur = false
    if (prevJobId == null && jobId != null && !this.career.isEntrepreneur) {
      this.recordDailyEvent('job_chosen')
    }
    return this.careerJobChangeResult(true, 'ok', prevJobId, this.career.jobId)
  }

  leaveCareerJob(): CareerJobChangeResult {
    const prevJobId = this.career.jobId
    if (prevJobId === null) {
      return this.careerJobChangeResult(false, 'already_unemployed', null, null)
    }
    this.ensureDailyPlan()
    ensureCareerDay(this.career, gameDay(this.gameTimeMs))
    this.career.jobId = null
    return this.careerJobChangeResult(true, 'ok', prevJobId, null)
  }

  setCharacterBackground(backgroundId: CharacterBackgroundId | null): void {
    this.career.backgroundId = backgroundId
  }

  doCareerAction(actionId: CareerActionId): { money: number; xp: number; stressDelta: number; levelUp: boolean } {
    if (actionId === 'isten_ayril') {
      const result = this.leaveCareerJob()
      if (result.ok) this.recordDailyEvent('career_action_completed')
      return { money: 0, xp: 0, stressDelta: 0, levelUp: false }
    }
    return this.runCareerAction(actionId, false)
  }

  /**
   * Oyun günü başında (kariyer günü sıfırlanınca) seviyenin açtığı hafif aksiyonları dokunmadan yapar.
   * `career_action` olayı YAYILMAZ (ses/titreşim tekrarı olmasın); günde tek `career_auto_work` olayı yayılır.
   */
  private runAutoWork(): void {
    const done: string[] = []
    let money = 0
    for (const actionId of autoWorkActions(this.career)) {
      if (this.career.actionsUsedToday.includes(actionId)) continue
      const r = this.runCareerAction(actionId, true)
      if (r.money > 0 || r.xp > 0) { done.push(actionId); money += r.money }
    }
    if (done.length > 0) this.emit({ type: 'career_auto_work', actions: done, money })
  }

  private runCareerAction(actionId: CareerActionId, auto: boolean): { money: number; xp: number; stressDelta: number; levelUp: boolean } {
    this.ensureDailyPlan()
    const currentDay = gameDay(this.gameTimeMs)
    const result = applyCareerAction(this.career, actionId, currentDay, this.incomePerDay())
    this.setStress(this.career.stress)
    // Satışçı geçmişi: 'Kariyer aksiyonu geliri +%12' kariyer aksiyonu gelirine uygulanır.
    const activeBonus = backgroundDef(this.characterBackground)?.activeIncomeBonus ?? 0
    if (activeBonus > 0 && result.money > 0) result.money = Math.floor(result.money * (1 + activeBonus))
    if (result.money > 0) this.creditMoney(result.money, { source: 'career_action', countsAsEarned: true, metadata: auto ? { action: actionId, auto: 1 } : { action: actionId } })
    if (!this.career.firstGoalComplete && this.totalEarned >= FIRST_GOAL_TARGET) {
      this.career.firstGoalComplete = true
    }
    if (!auto) this.emit({ type: 'career_action', actionId, money: result.money, levelUp: result.levelUp })
    if (result.money > 0) this.emit({ type: 'money_changed' })
    if (result.money > 0 || result.xp > 0) {
      this.career.actionsTotal = (this.career.actionsTotal ?? 0) + 1
      this.checkFirmsUnlock()
      this.recordDailyEvent('career_action_completed')
    }
    return result
  }

  // ── Firma seviyesi metodları ───────────────────────────────────────────────

  producerLevel(id: string): number {
    return this.producerLevels[id] ?? 1
  }

  highestOwnedFirmLevel(): number {
    let max = 1
    for (const p of PRODUCERS) {
      if ((this.producers[p.id] ?? 0) <= 0) continue
      max = Math.max(max, this.producerLevel(p.id))
    }
    return max
  }

  firmLevelUpCostFor(def: ProducerDef): number {
    const owned = this.producers[def.id] ?? 0
    return firmLevelUpCost(def, this.producerLevel(def.id), owned)
  }

  levelUpFirm(producerId: string): boolean {
    this.ensureDailyPlan()
    const def = PRODUCER_BY_ID.get(producerId)
    if (!def) return false
    const owned = this.producers[producerId] ?? 0
    if (owned <= 0) return false
    const level = this.producerLevel(producerId)
    if (level >= FIRM_MAX_LEVEL) return false
    const cost = this.firmLevelUpCostFor(def)
    if (this.money < cost) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'firm_level', firm: producerId } })
    this.assetPaid[`l:${producerId}:${level}`] = cost
    this.producerLevels[producerId] = level + 1
    this.addGazette(fmt('gz_firm_upgraded', { firm: producerName(def), level: String(level + 1) }), 'player')
    this.emit({ type: 'purchase' })
    this.emit({ type: 'money_changed' })
    this.recordDailyEvent('firm_level_upgraded')
    return true
  }

  /** Bir tier'daki tüm (sahip olunan) firmaların toplam günlük geliri. */
  tierIncomePerDay(tier: number): number {
    return PRODUCERS.reduce((sum, p) => (p.tier === tier ? sum + this.producerIncome(p) : sum), 0)
  }

  /**
   * Sektör verimliliği durumu (geç oyun para sink'i). eligible: en az bir firma sahibi ve maks değil ve para yeter.
   * gainPerDay: bir seviye eklenince günlük gelir farkı (tam hesap, durum değişmez). reason: null | 'maxed' | 'no_firm' | 'money'.
   */
  tierEfficiencyStatus(tier: number): {
    tier: number
    level: number
    max: number
    cost: number
    gainPerDay: number
    eligible: boolean
    reason: 'locked' | 'maxed' | 'no_firm' | 'money' | null
  } {
    const level = this.tierEfficiency[tier] ?? 0
    const max = TIER_EFFICIENCY_MAX_LEVEL
    const tierIncome = this.tierIncomePerDay(tier)
    const cost = tierEfficiencyCost(tierIncome, level)
    let reason: 'locked' | 'maxed' | 'no_firm' | 'money' | null = null
    // Kilit ömür boyu kazanca bağlı: IPO sonrası sıfırlanan totalEarned kilidi tekrar kapatmasın.
    if (this.lifetimeTotalEarned < TIER_EFFICIENCY_UNLOCK_EARNED) reason = 'locked'
    else if (level >= max) reason = 'maxed'
    else if (tierIncome <= 0) reason = 'no_firm'
    else if (!this.canAfford(cost)) reason = 'money'
    let gainPerDay = 0
    if (level < max && tierIncome > 0 && reason !== 'locked') {
      const before = this.incomePerDay()
      this.tierEfficiency[tier] = level + 1
      try {
        gainPerDay = this.incomePerDay() - before
      } finally {
        this.tierEfficiency[tier] = level
      }
    }
    return { tier, level, max, cost: Number.isFinite(cost) ? cost : 0, gainPerDay, eligible: reason === null, reason }
  }

  /** Sektör verimliliğinde bir seviye satın al. Yalnızca tier'da firma varken ve maks seviye değilken. */
  buyTierEfficiency(tier: number): boolean {
    const st = this.tierEfficiencyStatus(tier)
    if (!st.eligible) return false
    this.debitMoney(st.cost, { source: 'expense', metadata: { kind: 'tier_efficiency', tier } })
    // Ödenen tutar varlık olarak sayılır (firma seviyesi ve yükseltmelerle aynı): satın alma servet kaybı yaratmaz.
    this.assetPaid[`t:${tier}:${st.level}`] = st.cost
    this.tierEfficiency[tier] = st.level + 1
    this.emit({ type: 'purchase' })
    this.emit({ type: 'money_changed' })
    return true
  }

  /**
   * Geliştir butonu için tek doğruluk kaynağı: sahiplik/max/maliyet durumu,
   * gerçek başarısızlık nedeni ve seviye atlama ön izlemesi (mevcut→sonraki gelir).
   * Sonraki seviye geliri, gerçek `producerIncome` pipeline'ı geçici seviye
   * override'ı ile hesaplanır (UI kendi formülünü yazmaz).
   */
  firmLevelUpStatus(def: ProducerDef): {
    owned: boolean; atMax: boolean; canLevelUp: boolean;
    reason: 'not_owned' | 'max' | 'insufficient' | null;
    level: number; nextLevel: number; cost: number;
    currentIncome: number; nextIncome: number; incomePct: number;
  } {
    const owned = (this.producers[def.id] ?? 0) > 0
    const level = this.producerLevel(def.id)
    const atMax = level >= FIRM_MAX_LEVEL
    const cost = owned && !atMax ? this.firmLevelUpCostFor(def) : 0
    const currentIncome = this.baseline(() => this.producerIncome(def))
    let nextIncome = currentIncome
    if (owned && !atMax) {
      const had = Object.prototype.hasOwnProperty.call(this.producerLevels, def.id)
      const prev = this.producerLevels[def.id]
      this.producerLevels[def.id] = level + 1
      try { nextIncome = this.baseline(() => this.producerIncome(def)) }
      finally { if (had) this.producerLevels[def.id] = prev!; else delete this.producerLevels[def.id] }
    }
    const incomePct = currentIncome > 0 ? Math.round((nextIncome / currentIncome - 1) * 100) : 0
    let reason: 'not_owned' | 'max' | 'insufficient' | null = null
    let canLevelUp = false
    if (!owned) reason = 'not_owned'
    else if (atMax) reason = 'max'
    else if (this.money < cost) reason = 'insufficient'
    else canLevelUp = true
    return { owned, atMax, canLevelUp, reason, level, nextLevel: level + 1, cost, currentIncome, nextIncome, incomePct }
  }

  // ── Firma geliştirme metodları ─────────────────────────────────────────────

  firmUpgradesPurchased(producerId: string): string[] {
    return this.producerUpgrades[producerId] ?? []
  }

  firmUpgradeCostFor(def: ProducerDef, upgradeId: string): number {
    const up = firmUpgradeDef(def, upgradeId)
    if (!up) return Infinity
    const owned = this.producers[def.id] ?? 0
    return firmUpgradeCost(def, up, owned)
  }

  firmUpgradeStatus(producerId: string, upgradeId: string): {
    producerId: string
    upgradeId: string
    owned: boolean
    purchased: boolean
    cost: number
    canBuy: boolean
    code: 'ok' | 'producer_not_found' | 'invalid_upgrade' | 'not_owned' | 'already_purchased' | 'insufficient_money'
    missingMoney: number
    incomeBefore: number
    incomeAfter: number
    dailyIncomeDelta: number
    paybackDays: number | null
  } {
    const def = PRODUCER_BY_ID.get(producerId)
    if (!def) {
      return {
        producerId,
        upgradeId,
        owned: false,
        purchased: false,
        cost: 0,
        canBuy: false,
        code: 'producer_not_found',
        missingMoney: 0,
        incomeBefore: 0,
        incomeAfter: 0,
        dailyIncomeDelta: 0,
        paybackDays: null,
      }
    }

    const ownedCount = this.producers[producerId] ?? 0
    const owned = ownedCount > 0
    const purchased = this.firmUpgradesPurchased(producerId).includes(upgradeId)
    const up = firmUpgradeDef(def, upgradeId)
    const incomeBefore = Math.round(this.producerIncome(def))
    if (!up) {
      return {
        producerId,
        upgradeId,
        owned,
        purchased,
        cost: 0,
        canBuy: false,
        code: 'invalid_upgrade',
        missingMoney: 0,
        incomeBefore,
        incomeAfter: incomeBefore,
        dailyIncomeDelta: 0,
        paybackDays: null,
      }
    }

    const cost = firmUpgradeCost(def, up, ownedCount)
    let incomeAfter = incomeBefore
    if (owned && !purchased) {
      const had = Object.prototype.hasOwnProperty.call(this.producerUpgrades, producerId)
      const prev = this.producerUpgrades[producerId]
      this.producerUpgrades[producerId] = [...(prev ?? []), upgradeId]
      try {
        incomeAfter = Math.round(this.producerIncome(def))
      } finally {
        if (had) this.producerUpgrades[producerId] = prev!
        else delete this.producerUpgrades[producerId]
      }
    }

    const dailyIncomeDelta = Math.max(0, incomeAfter - incomeBefore)
    const paybackDays = dailyIncomeDelta > 0 && isFinite(cost) ? Math.ceil(cost / dailyIncomeDelta) : null
    let code: 'ok' | 'not_owned' | 'already_purchased' | 'insufficient_money' = 'ok'
    if (!owned) code = 'not_owned'
    else if (purchased) code = 'already_purchased'
    else if (this.money < cost) code = 'insufficient_money'
    const canBuy = code === 'ok'
    return {
      producerId,
      upgradeId,
      owned,
      purchased,
      cost,
      canBuy,
      code,
      missingMoney: code === 'insufficient_money' ? Math.max(0, cost - this.money) : 0,
      incomeBefore,
      incomeAfter,
      dailyIncomeDelta,
      paybackDays,
    }
  }

  buyFirmUpgrade(producerId: string, upgradeId: string): boolean {
    const def = PRODUCER_BY_ID.get(producerId)
    if (!def) return false
    const owned = this.producers[producerId] ?? 0
    if (owned <= 0) return false
    const purchased = this.firmUpgradesPurchased(producerId)
    if (purchased.includes(upgradeId)) return false
    const up = firmUpgradeDef(def, upgradeId)
    if (!up) return false
    const cost = firmUpgradeCost(def, up, owned)
    if (!isFinite(cost) || this.money < cost) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'firm_upgrade', firm: producerId, upgrade: upgradeId } })
    this.assetPaid[`f:${producerId}:${upgradeId}`] = cost
    this.producerUpgrades[producerId] = [...purchased, upgradeId]
    this.addGazette(fmt('gz_firm_improvement', { emoji: up.emoji, firm: producerName(def), upgrade: up.name }), 'player')
    this.emit({ type: 'purchase' })
    this.emit({ type: 'money_changed' })
    return true
  }

  // ── Departman metodları ────────────────────────────────────────────────────

  departmentUpgradeCostFor(id: DepartmentId): number {
    return departmentUpgradeCost(id, this.departments[id] ?? 0)
  }

  upgradeDepartment(id: DepartmentId): boolean {
    this.ensureDailyPlan()
    const cost = this.departmentUpgradeCostFor(id)
    if (!isFinite(cost) || this.money < cost) return false
    this.debitMoney(cost, { source: 'expense', metadata: { kind: 'department', id } })
    this.departments[id] = (this.departments[id] ?? 0) + 1
    this.emit({ type: 'purchase' })
    this.emit({ type: 'money_changed' })
    this.recordDailyEvent('department_upgraded')
    return true
  }

  // ── Günlük Plan (DailyPlan) ──────────────────────────────────────────────

  private buildDailyEligibilitySnapshot(): EligibilitySnapshot {
    const canAffordAnyFirm = PRODUCERS.some(p => {
      if (!isProducerUnlocked(p, this.totalEarned, this.forcedUnlocks, this.ipoCount)) return false
      const owned = this.producers[p.id] ?? 0
      return this.money >= this.producerCostFor(p, owned, 1) * DAILY_TASK_SPEND_BUFFER
    })
    const upgradeableFirms = PRODUCERS.filter(p => {
      const owned = this.producers[p.id] ?? 0
      return owned > 0 && (this.producerLevels[p.id] ?? 1) < FIRM_MAX_LEVEL
    })
    const hasUpgradeableFirm = upgradeableFirms.length > 0
    const canAffordAnyUpgrade = upgradeableFirms.some(
      p => this.money >= this.firmLevelUpCostFor(p) * DAILY_TASK_SPEND_BUFFER
    )
    // Pass money/BUFFER so canUnlockCity's money check becomes: money >= cost*BUFFER.
    // Rep and IPO checks inside canUnlockCity remain exact (no buffer applied).
    const canUnlockAnyCity = buildCityPath(this.country).some(
      c => !this.cities.unlocked.includes(c.id) && this.cityUnlockStatus(c.id, this.money / DAILY_TASK_SPEND_BUFFER).ok
    )
    const hasDeptToUpgrade = DEPARTMENTS.some(d => {
      const level = this.departments[d.id] ?? 0
      if (level >= DEPARTMENT_MAX_LEVEL) return false
      return this.money >= departmentUpgradeCost(d.id, level) * DAILY_TASK_SPEND_BUFFER
    })
    const minWellbeingCost = Math.min(...WELLBEING_ACTIVITIES.map(a => a.cost))
    // HOME_ROOMS omitted: buyHomeRoom does not emit life_item_bought.
    const minLifeItemCost = Math.min(
      ...RESIDENCES.filter(r => r.buyCost > 0).map(r => r.buyCost),
      ...VEHICLES.filter(v => v.buyCost > 0).map(v => v.buyCost),
      ...PETS.map(p => p.buyCost),
    )
    const canDoMarketAction =
      Object.values(this.stock.tickers).some(t => this.money >= t.price) ||
      Object.values(this.stock.tickers).some(t => t.shares > 0)
    // TAPS1-01: uygunluk isimli menajerlere göre — yönetici atanmamış, sahip olunan firmaya uygun ve bütçeye
    // sığan bir isimli menajer (ya da zaten işe alınmış boşta menajer) var mı.
    const canHireManager = this.canAssignAnyNamedManager(DAILY_TASK_SPEND_BUFFER)
    return {
      hasJob: this.career.jobId != null && !this.career.isEntrepreneur,
      isEntrepreneur: this.career.isEntrepreneur,
      firmCount: Object.values(this.producers).filter(c => c > 0).length,
      canAffordAnyFirm,
      hasUpgradeableFirm,
      canAffordAnyUpgrade,
      canUnlockAnyCity,
      hasDeptToUpgrade,
      affordableWellbeing: this.money >= minWellbeingCost * DAILY_TASK_SPEND_BUFFER,
      affordableLifeItem:  this.money >= minLifeItemCost * DAILY_TASK_SPEND_BUFFER,
      canDoMarketAction,
      canHireManager,
      // Audit (2026-06): all five tabs open without any page-level gate.
      canVisitCareer: true,
      canVisitFirms:  true,
      canVisitMarket: true,
      canVisitEmpire: true,
      canVisitLife:   true,
    }
  }

  ensureDailyPlan(): boolean {
    const dayKey = localDayKey()
    if (this.dailyPlan?.version === 1 && this.dailyPlan.dayKey === dayKey) {
      if (this.career.isEntrepreneur && this.dailyPlan.taskIds.some((t) => t === 'career_action' || t === 'pick_job')
        && repairPlanForBossMode(this.dailyPlan, this.buildDailyEligibilitySnapshot())) {
        this.emit({ type: 'daily_plan_updated' })
        return true
      }
      return false
    }
    const snap = this.buildDailyEligibilitySnapshot()
    this.dailyPlan = createDailyPlanState(dayKey, selectDailyTasks(snap, dayKey))
    this.emit({ type: 'daily_plan_updated' })
    return true
  }

  recordDailyEvent(event: DailyEvent): void {
    this.ensureDailyPlan()
    const plan = this.dailyPlan!
    let changed = false
    for (const taskId of plan.taskIds) {
      const def = TASK_DEFS.find(d => d.id === taskId)
      if (!def || def.event !== event) continue
      if (plan.claimed.includes(taskId)) continue
      const prev = plan.progress[taskId] ?? 0
      if (prev < def.target) {
        plan.progress[taskId] = Math.min(def.target, prev + 1)
        changed = true
      }
    }
    if (changed) this.emit({ type: 'daily_plan_updated' })
  }

  claimDailyTask(taskId: DailyTaskId): boolean {
    this.ensureDailyPlan()
    const plan = this.dailyPlan!
    if (!plan.taskIds.includes(taskId)) return false
    if (plan.claimed.includes(taskId)) return false
    const def = TASK_DEFS.find(d => d.id === taskId)
    if (!def || (plan.progress[taskId] ?? 0) < def.target) return false
    plan.claimed.push(taskId)
    this.creditMoney(def.reward, { source: 'reward', countsAsEarned: true, metadata: { kind: 'daily_task', id: taskId } })
    this.emit({ type: 'daily_plan_updated' })
    return true
  }

  claimDailyCompletionBonus(): boolean {
    this.ensureDailyPlan()
    const plan = this.dailyPlan!
    if (plan.completionBonusClaimed) return false
    if (plan.taskIds.length !== 4) return false
    if (!plan.taskIds.every(id => plan.claimed.includes(id))) return false
    plan.completionBonusClaimed = true
    const bonusAmt = dailyCompletionBonusAmount(plan.taskIds)
    this.addMoney(bonusAmt, false) // kazanç sayılmaz (transfer), günlük-hedef/pasif izleme korunur
    this.recordMoneyTx(bonusAmt, 'credit', 'reward', false, { kind: 'daily_bonus' })
    this.addReputation(DAILY_BONUS_REPUTATION)
    this.emit({ type: 'daily_plan_updated' })
    return true
  }

  toJSON(): SerializableState {
    return {
      money: this.money,
      totalEarned: this.totalEarned,
      totalClicks: this.totalClicks,
      producers: { ...this.producers },
      purchasedUpgrades: [...this.purchasedUpgrades],
      prestigePoints: this.prestigePoints,
      lifetimePrestige: this.lifetimePrestige,
      lastSaveTime: Date.now(),
      offlineSettledUntil: this.offlineSettledUntil,
      wallClockHighWater: (setClockFloor(Date.now()), getClockFloor()),
      dailyLastClaim: this.dailyLastClaim,
      dailyStreak: this.dailyStreak,
      adIncomeBoostUntil: this.adIncomeBoostUntil,
      rewardedAdsToday: this.rewardedAdsToday,
      rewardedAdsDay: this.rewardedAdsDay,
      luckyChestReady: this.luckyChestReady,
      firmMaxedSeen: { ...this.firmMaxedSeen },
      upgradeTargetMigrated: true,
      goldenEvent: this.activeEvent ? { id: this.activeEvent.id, remainingMs: this.goldenEventRemainingMs() } : null,
      research: { ...this.research },
      achievements: [...this.achievements],
      missions: this.missions.map((m) => ({ ...m })),
      missionsDay: this.missionsDay,
      comboBest: this.comboBest,
      eventsSeen: this.eventsSeen,
      sessionEarned: this.sessionEarned,
      businessesBoughtSession: this.businessesBoughtSession,
      upgradesBoughtSession: this.upgradesBoughtSession,
      eventBoostUntil: this.eventBoostUntil,
      playTimeMs: this.playTimeMs,
      firstBusinessPlayTimeMs: this.firstBusinessPlayTimeMs,
      gameTimeMs: this.gameTimeMs,
      gamePaused: this.gamePaused,
      tutorialDone: this.tutorialDone,
      onboardingComplete: this.onboardingComplete,
      country: this.country,
      ipoCount: this.ipoCount,
      lifetimeTotalEarned: this.lifetimeTotalEarned,
      managers: { ...this.managers },
      stock: structuredClone(this.stock),
      bank: { ...this.bank },
      weekly: { ...this.weekly },
      milestonesReached: [...this.milestonesReached],
      managerDiscountActive: this.managerDiscountActive,
      dailyGoalEarned: this.dailyGoalEarned,
      dailyGoalDay: this.dailyGoalDay,
      dailyGoalClaimed: this.dailyGoalClaimed,
      dailyGoalTargetSnapshot: this.dailyGoalTargetSnapshot,
      dailyGoalRewardSnapshot: this.dailyGoalRewardSnapshot,
      season: {
        ...this.season,
        claimedTiers: [...this.season.claimedTiers],
        claimedPremiumTiers: [...this.season.claimedPremiumTiers],
      },
      prestigeTree: { ...this.prestigeTree },
      managerAutoBuy: { ...this.managerAutoBuy },
      autoBuyReservePct: this.autoBuyReservePct,
      nightEarningsSession: this.nightEarningsSession,
      hapticsEnabled: this.hapticsEnabled,
      reducedMotion: this.reducedMotion,
      removeAdsOwned: this.removeAdsOwned,
      vipPassActive: this.vipPassActive,
      lifestyle: { ...this.lifestyle, pets: [...this.lifestyle.pets], ownedPets: this.lifestyle.ownedPets ? this.lifestyle.ownedPets.map((p) => ({ ...p })) : [] },
      lifeEvents: this.lifeEvents.map((e) => ({ ...e })),
      pendingConsequences: this.pendingConsequences.map((c) => ({ ...c })),
      eventChoiceHistory: this.eventChoiceHistory.map((r) => ({ ...r })),
      characterAlignment: { ...this.characterAlignment },
      abilityCooldowns: { ...this.abilityCooldowns },
      activeRivalEvents: this.activeRivalEvents.map((e) => ({ ...e })),
      lastRivalEventFiredDay: this.lastRivalEventFiredDay,
      dayGates: this.dayGateValues(),
      migrationRefund: this.migrationRefundPending ? { items: this.migrationRefundPending.items.map((i) => ({ ...i })), total: this.migrationRefundPending.total } : null,
      health: { ...this.health },
      lastAnnualSummaryYear: this.lastAnnualSummaryYear,
      personality: this.personality,
      playerSkills: { unlocked: [...this.playerSkills.unlocked], lifeEventsResolved: this.playerSkills.lifeEventsResolved },
      dailyRoutineDay: this.dailyRoutineDay,
      dailyRoutineUsed: [...this.dailyRoutineUsed],
      friendships: { friends: this.friendships.friends.map((f) => ({ ...f })), lastFriendshipTickDay: this.friendships.lastFriendshipTickDay },
      mentorEnemy: { ...this.mentorEnemy },
      legacyScore: this.legacyScore,
      education: this.education,
      hobby: { ...this.hobby },
      ageMilestonesShown: [...this.ageMilestonesShown],
      travel: { ...this.travel },
      diseases: this.diseases.map((d) => ({ ...d })),
      siblings: this.siblings.map((s) => ({ ...s })),
      fameState: { ...this.fameState },
      karma: this.karma,
      characterProfile: this.characterProfile ? { ...this.characterProfile } : null,
      characterIncomeDailyBonus: this.characterIncomeDailyBonus,
      profileResearchBonus: this.profileResearchBonus,
      profileExpenseMult: this.profileExpenseMult,
      characterBackground: this.characterBackground,
      career: { ...this.career, actionsUsedToday: [...this.career.actionsUsedToday] },
      producerLevels: { ...this.producerLevels },
      tierEfficiency: { ...this.tierEfficiency },
      assetPaid: { ...this.assetPaid },
      producerUpgrades: Object.fromEntries(
        Object.entries(this.producerUpgrades).map(([k, v]) => [k, [...v]])
      ),
      departments: { ...this.departments },
      departmentTasksClaimed: [...this.departmentTasksClaimed],
      netWorthHistory: [...this.netWorthHistory],
      difficulty: this.difficulty,
      difficultyChosen: this.difficultyChosen,
      playerName: this.playerName,
      birthYear: this.birthYear,
      playerGender: this.playerGender,
      forcedUnlocks: [...this.forcedUnlocks],
      illegalHeat: this.illegalHeat,
      unlockedThemes: [...this.unlockedThemes],
      activeTheme: this.activeTheme,
      codexUnlockDates: { ...this.codexUnlockDates },
      undergroundCooldowns: { ...this.undergroundCooldowns },
      heatShieldUntil: this.heatShieldUntil,
      heatProtectionUntil: this.heatProtectionUntil,
      launderingUntil: this.launderingUntil,
      lastActiveAt: Date.now(),
      pendingOfflineEarnings: this.pendingOfflineEarnings,
      offlineRewardBasis: this.offlineBasis,
      offlineRewardSettlementAt: this.offlineRewardSettlementAt,
      offlineRewardPresentedSettlementAt: this.offlineRewardPresentedSettlementAt,
      comebackClaimedDay: this.comebackClaimedDay,
      comebackPending: this.comebackPending,
      comebackSettlementAt: this.comebackSettlementAt,
      comebackPresentedSettlementAt: this.comebackPresentedSettlementAt,
      notificationPrefs: { ...this.notificationPrefs },
      surpriseInvestorUntil: this.surpriseInvestorUntil,
      surpriseInvestorDay: this.surpriseInvestorDay,
      seenStoryBeats: [...this.seenStoryBeats],
      earnedBadges: [...this.earnedBadges],
      raidsToday: this.raidsToday,
      raidsDay: this.raidsDay,
      heatWasCritical: this.heatWasCritical,
      heatSurvived: this.heatSurvived,
      undergroundLawyerUsed: this.undergroundLawyerUsed,
      comebackClaimed: this.comebackClaimed,
      streakMilestonesClaimed: [...this.streakMilestonesClaimed],
      dynasty: {
        ...this.dynasty,
        children: this.dynasty.children.map((c) => ({ ...c })),
      },
      activeMarketNews: this.activeMarketNews ? { ...this.activeMarketNews } : null,
      shopBoostUntil: this.shopBoostUntil,
      upgradeDiscountActive: this.upgradeDiscountActive,
      undergroundTree: { ...this.undergroundTree },
      advisorBuys: this.advisorBuys,
      empire: {
        football: this.empire.football.map((c) => ({ ...c })),
        politics: { ...this.empire.politics },
        darkIndustry: { ...this.empire.darkIndustry },
      },
      gameStartYear: this.gameStartYear,
      pendingBoosts: this.pendingBoosts.map((b) => ({ ...b })),
      chestPityCounter: this.chestPityCounter,
      chestTickets: this.chestTickets,
      campaign: {
        ...this.campaign,
        completedChapters: [...this.campaign.completedChapters],
      },
      bankruptcyRecoveryPool: this.bankruptcyRecoveryPool,
      bankruptcyRecoveryClaimed: this.bankruptcyRecoveryClaimed,
      bankruptcySeizedSnapshot: this.bankruptcySeizedSnapshot.map((item) => ({ ...item })),
      bankruptcyReport: this.bankruptcyReport ? { ...this.bankruptcyReport } : null,
      lastBankruptcyAt: this.lastBankruptcyAt,
      bankruptcyCashGraceSince: this.bankruptcyCashGraceSince,
      reputation: this.reputation,
      rivals: this.rivals.map((r) => ({ ...r, sectorFocus: [...r.sectorFocus] })),
      chronicle: this.chronicle.map((e) => ({ ...e })),
      legacyMonuments: this.legacyMonuments.map((m) => ({ ...m })),
      victoriesUnlocked: [...this.victoriesUnlocked],
      totalRaidsCaught: this.totalRaidsCaught,
      presidentSeasons: this.presidentSeasons,
      presidentSinceSeasonKey: this.presidentSinceSeasonKey,
      lastWorldStageId: this.lastWorldStageId,
      childCrises: this.childCrises.map((c) => ({ ...c })),
      gazetteEntries: this.gazetteEntries.map((e) => ({ ...e })),
      activeCrisis: this.activeCrisis ? { ...this.activeCrisis } : null,
      crisisIncomeMult: this.crisisIncomeMult,
      crisisIncomeUntil: this.crisisIncomeUntil,
      crisisHoldBonusUntil: this.crisisHoldBonusUntil,
      victoryMechanics: [...this.victoryMechanics],
      bankruptcyCount: this.bankruptcyCount,
      insurance: { ...this.insurance },
      commodities: structuredClone(this.commodities),
      investmentOffer: this.investmentOffer ? { ...this.investmentOffer } : null,
      pendingInvestments: this.pendingInvestments.map((i) => ({ ...i })),
      franchises: this.franchises.map((f) => ({ ...f })),
      namedManagers: this.namedManagers.map((m) => ({ ...m })),
      firmManagerAssignments: Object.keys(this.firmManagerAssignments).length > 0 ? { ...this.firmManagerAssignments } : undefined,
      pendingRivalOffer: this.pendingRivalOffer ? { ...this.pendingRivalOffer } : null,
      undergroundMarketActive: [...this.undergroundMarketActive],
      advisorTip: this.advisorTip ? { ...this.advisorTip } : null,
      advisorTipDay: this.advisorTipDay,
      calendarPurchaseDay: this.calendarPurchaseDay,
      lastCrisisGameDay: this.lastCrisisGameDay,
      lastInvestmentOfferDay: this.lastInvestmentOfferDay,
      playerTitleId: this.playerTitleId,
      baronHistory: this.baronHistory.map((b) => ({ ...b, achievements: [...b.achievements], weaknesses: [...b.weaknesses] })),
      baronCounter: this.baronCounter,
      currentBaronStartedGameDay: this.currentBaronStartedGameDay,
      baronLifePeakNetWorth: this.baronLifePeakNetWorth,
      baronLifeEarnedStart: this.baronLifeEarnedStart,
      baronLifeRaidsUninsured: this.baronLifeRaidsUninsured,
      baronLifeChildCrises: this.baronLifeChildCrises,
      cities: {
        unlocked: [...this.cities.unlocked],
        activeCity: this.cities.activeCity,
        cityReputation: { ...this.cities.cityReputation },
        branches: (this.cities.branches ?? []).map((b) => ({ ...b })),
        presence: JSON.parse(JSON.stringify(this.cities.presence ?? {})),
        taken: JSON.parse(JSON.stringify(this.cities.taken ?? {})),
        tiers: { ...(this.cities.tiers ?? {}) },
        log: (this.cities.log ?? []).map((e) => ({ ...e })),
        migrated: this.cities.migrated ?? true,
      },
      torpil: this.torpil.map((t) => ({ ...t })),
      producerModernized: { ...this.producerModernized },
      pendingUndo: this.pendingUndo ? { ...this.pendingUndo } : null,
      eventPacing: {
        lastByDedupeKey: { ...this.eventPacing.lastByDedupeKey },
        lastByFamily: { ...this.eventPacing.lastByFamily },
        majorByDay: { ...this.eventPacing.majorByDay },
        lastSeriousDecisionDay: this.eventPacing.lastSeriousDecisionDay,
        nextSeriousDecisionDay: this.eventPacing.nextSeriousDecisionDay,
        lastSeriousDecisionByEventId: { ...this.eventPacing.lastSeriousDecisionByEventId },
        lastSeriousDecisionByFamily: { ...this.eventPacing.lastSeriousDecisionByFamily },
      },
      lastDisasterGameDay: this.lastDisasterGameDay,
      dynastyPassiveIncome: this.dynastyPassiveIncome,
      peakIncomePerDay: this.peakIncomePerDay,
      ipoOffset: this.ipoOffset,
      ipoHistory: this.ipoHistory.map((r) => ({ ...r })),
      ipo2Migrated: true,
      legacyIpoRounds: this.legacyIpoRounds,
      prestigeShopPurchased: [...this.prestigeShopPurchased],
      dailyPlan: this.dailyPlan ?? null,
      pendingDecisions: this.pendingDecisions.length > 0 ? [...this.pendingDecisions] : undefined,
      moneyTransactions: this.moneyTransactions.length > 0 ? this.moneyTransactions.slice(-MONEY_TX_LIMIT) : undefined,
    }
  }

  /**
   * v4: tıklama geliri kaldırıldı. Eski kayıtlardaki tıklama içeriğini taşır (idempotent):
   * - tıklama yükseltmesi: ödenen tutar iade (assetPaid yoksa taban fiyat × maliyet ölçeği)
   * - prestij mağazası / ağacı: PRESTIGE_REMOVED_IDS'e göre yeni kimlik ya da puan iadesi
   * - mentor tıklama bonusu: gelir bonusuna eklenir
   * - tıklama haftası: Yatırım Maratonu
   * - tıklama görevi (tamamlanamaz hale gelir): tamamlanmış sayılır, ödülü alınabilir
   */
  private migrateV4RemovedContent(data: SerializableState): void {
    const raw = data as unknown as {
      assetPaid?: Record<string, number>
      prestigeShopPurchased?: string[]
      mentorEnemy?: { mentorClickBonusPct?: number }
      weekly?: { eventId?: string }
    }
    for (const id of Object.keys(REMOVED_CLICK_UPGRADE_REFUNDS)) {
      if (!this.purchasedUpgrades.has(id)) continue
      this.purchasedUpgrades.delete(id)
      const paid = raw.assetPaid?.[`g:${id}`]
      this.addMigrationRefund('v4_mig_reason_click_upgrade', paid ?? Math.floor(REMOVED_CLICK_UPGRADE_REFUNDS[id]! * ECONOMY_UPGRADE_COST_SCALE), 'money', `removed_click_upgrade:${id}`)
    }
    if (Array.isArray(raw.prestigeShopPurchased)) {
      this.prestigeShopPurchased = [...new Set(raw.prestigeShopPurchased.map((id) => PRESTIGE_REMOVED_IDS[id]?.replacedBy ?? id))]
    }
    for (const [id, info] of Object.entries(PRESTIGE_REMOVED_IDS)) {
      if (this.prestigeTree[id] !== true) continue
      delete this.prestigeTree[id]
      if (info.replacedBy) this.prestigeTree[info.replacedBy] = true
      if (info.refundPoints) this.addMigrationRefund('v4_mig_reason_prestige_stock', info.refundPoints, 'prestige', `removed_prestige:${id}`)
    }
    const mentorTap = raw.mentorEnemy?.mentorClickBonusPct ?? 0
    if (mentorTap > 0) this.mentorEnemy.mentorIncomeBonusPct += mentorTap
    delete (this.mentorEnemy as unknown as Record<string, unknown>).mentorClickBonusPct
    if (raw.weekly?.eventId === 'click_marathon') this.weekly.eventId = 'marathon_week'
    for (const m of this.missions as unknown as { type?: string; progress: number; target: number }[]) {
      if (m.type === 'clicks') m.progress = m.target
    }
  }

  /**
   * IPO2 eski kayıt geçişi (bir kez; yeni kayıtlar `ipo2Migrated` taşır). Kural:
   * - Tamamlanmış tur sayısı (`ipoCount`), kazanılan puanlar ve satın alınanlar AYNEN kalır; hiçbiri düşmez.
   * - Eski koşu `totalEarned`'ı her IPO'da sıfırlıyordu. Ölçü = totalEarned + ipoOffset; offset, oyuncuyu
   *   tamamladığı son turun eşiğinden başlatır (kredi) ve en çok SIRADAKİ turun eşiğine kadar çıkarır:
   *   yükte en fazla BİR tur hazır olur, fazla kazanç sayılmaz (bedava tur yağmuru yok).
   * - Kaldırılan "her IPO'da başlangıç" dükkan kalemleri puan olarak iade edilir.
   * - Kaldırılan modernizasyon: ödenenlerin güncel bedeli nakit iade edilir, bayraklar temizlenir.
   */
  private migrateIpo2(data: SerializableState): void {
    if (data.ipo2Migrated) return
    const k = this.ipoCount
    this.legacyIpoRounds = k // eski turlar ×1,15 çarpanını korur
    const credit = k > 0 ? ipoThreshold(k - 1) : 0
    const target = Math.min(credit + this.totalEarned, ipoThreshold(k))
    this.ipoOffset = target - this.totalEarned
    for (const [id, cost] of Object.entries(PRESTIGE_RETIRED_SHOP_REFUNDS)) {
      if (!this.prestigeShopPurchased.includes(id)) continue
      this.prestigeShopPurchased = this.prestigeShopPurchased.filter((x) => x !== id)
      this.addMigrationRefund('ipo2_mig_reason_shop_retired', cost, 'prestige', `retired_shop:${id}`)
    }
    for (const [id, on] of Object.entries(this.producerModernized)) {
      if (!on) continue
      const def = PRODUCER_BY_ID.get(id)
      const owned = this.producers[id] ?? 0
      if (def && owned > 0) this.addMigrationRefund('ipo2_mig_reason_modernize', modernizeCost(def, owned), 'money', `retired_modernize:${id}`)
    }
    this.producerModernized = {}
    // Firma kilitleri: tur şartları yeni merdivene taşındı (T14-15: 11, T17-19: 13, T20: 15). Eski kuralla (1/2/3) zaten
    // açık olan firmalar kilitlenmesin diye halka arz şartından muaf işaretlenir.
    for (const [id, oldReq] of Object.entries(OLD_IPO_FIRM_REQUIREMENTS)) {
      if (this.ipoCount >= oldReq) this.forcedUnlocks.add('ipo:' + id)
    }
  }

  /** ENG3-01: günlük kapı değerleri (kayda yazılır). */
  dayGateValues(): Record<DayGateKey, number> {
    return {
      lastRivalEventDay: this.lastRivalEventDay,
      lastRivalTickDay: this.lastRivalTickDay,
      lastDiseaseTickDay: this.lastDiseaseTickDay,
      lastInsuranceChargeDay: this.lastInsuranceChargeDay,
      lastDynastyGameDay: this.lastDynastyGameDay,
      lastMarketNewsGameDay: this.lastMarketNewsGameDay,
      lastLifestyleTickDay: this.lastLifestyleTickDay,
      lastHealthTickDay: this.lastHealthTickDay,
      lastPetTickDay: this.lastPetTickDay,
      lastFameTickDay: this.lastFameTickDay,
      lastSpouseTickDay: this.lastSpouseTickDay,
      lastAgeMilestoneTickDay: this.lastAgeMilestoneTickDay,
      lastHobbyTickDay: this.lastHobbyTickDay,
      lastMentorTickDay: this.lastMentorTickDay,
      lastLifeEventTickDay: this.lastLifeEventTickDay,
      lastAnnualSummaryDay: this.lastAnnualSummaryDay,
      lastSiblingTickYear: this.lastSiblingTickYear,
    }
  }

  /**
   * ENG3-01: kapıları geri yükler. Kayıtta olmayan (eski sürüm) kapı, yüklenen günün değerine
   * ayarlanır: kayıt o günün işlemlerinden SONRA alındığı için aynı gün tekrar çalışmamalı.
   */
  private restoreDayGates(saved: Partial<Record<DayGateKey, number>> | undefined): void {
    const day = gameDay(this.gameTimeMs)
    const year = gameYear(this.gameTimeMs)
    const pick = (k: DayGateKey, fallback: number): number => {
      const v = saved?.[k]
      return typeof v === 'number' && Number.isFinite(v) ? v : fallback
    }
    this.lastRivalEventDay = pick('lastRivalEventDay', day)
    this.lastRivalTickDay = pick('lastRivalTickDay', day)
    this.lastDiseaseTickDay = pick('lastDiseaseTickDay', day)
    this.lastInsuranceChargeDay = pick('lastInsuranceChargeDay', day)
    this.lastDynastyGameDay = pick('lastDynastyGameDay', day)
    this.lastMarketNewsGameDay = pick('lastMarketNewsGameDay', day)
    this.lastLifestyleTickDay = pick('lastLifestyleTickDay', day)
    this.lastHealthTickDay = pick('lastHealthTickDay', day)
    this.lastPetTickDay = pick('lastPetTickDay', day)
    this.lastFameTickDay = pick('lastFameTickDay', day)
    this.lastSpouseTickDay = pick('lastSpouseTickDay', day)
    this.lastAgeMilestoneTickDay = pick('lastAgeMilestoneTickDay', day)
    this.lastHobbyTickDay = pick('lastHobbyTickDay', day)
    this.lastMentorTickDay = pick('lastMentorTickDay', day)
    this.lastLifeEventTickDay = pick('lastLifeEventTickDay', day)
    this.lastAnnualSummaryDay = pick('lastAnnualSummaryDay', day)
    this.lastSiblingTickYear = pick('lastSiblingTickYear', year)
  }

  loadFrom(data: SerializableState): void {
    this.money = data.money
    this.totalEarned = data.totalEarned
    this.lastRankIndex = PLAYER_RANKS.indexOf(currentRank(this.totalEarned))
    this.totalClicks = data.totalClicks
    this.moneyTransactions = Array.isArray(data.moneyTransactions) ? data.moneyTransactions.slice(-MONEY_TX_LIMIT) : []
    // H2-18: sayaç, listede görülen EN BÜYÜK sayısal id'den devam eder (eskiden liste uzunluğundan başlıyor,
    // yeniden yükleme sonrası id'ler tx2900 → tx1 diye geriye sarıyordu).
    this.moneyTxCounter = this.moneyTransactions.reduce((mx, t) => {
      const n = Number(String(t.id).replace(/^tx/, ''))
      return Number.isFinite(n) && n > mx ? n : mx
    }, this.moneyTransactions.length)
    this.producers = { ...data.producers }
    for (const p of PRODUCERS) {
      if (this.producers[p.id] === undefined) this.producers[p.id] = 0
    }
    this.purchasedUpgrades = new Set(data.purchasedUpgrades)
    this.prestigePoints = data.prestigePoints
    this.lifetimePrestige = data.lifetimePrestige
    this.dailyLastClaim = data.dailyLastClaim
    this.dailyStreak = data.dailyStreak
    this.adIncomeBoostUntil = data.adIncomeBoostUntil
    this.rewardedAdsToday = data.rewardedAdsToday
    this.rewardedAdsDay = data.rewardedAdsDay
    this.luckyChestReady = data.luckyChestReady
    if (data.firmMaxedSeen) {
      this.firmMaxedSeen = { ...data.firmMaxedSeen }
    } else {
      // Eski kayıt: zaten maksimumda olan firmalar için olay tekrar üretilmez.
      this.firmMaxedSeen = {}
      for (const p of PRODUCERS) if (this.isProducerMaxed(p.id)) this.firmMaxedSeen[p.id] = true
    }
    this.research = { ...data.research }
    for (const r of RESEARCH_NODES) {
      if (this.research[r.id] === undefined) this.research[r.id] = 0
    }
    this.achievements = new Set(data.achievements ?? [])
    this.missions = data.missions ?? []
    this.missionsDay = data.missionsDay ?? ''
    this.comboBest = data.comboBest ?? 0
    this.eventsSeen = data.eventsSeen ?? 0
    this.sessionEarned = data.sessionEarned ?? 0
    this.businessesBoughtSession = data.businessesBoughtSession ?? 0
    this.upgradesBoughtSession = data.upgradesBoughtSession ?? 0
    this.eventBoostUntil = data.eventBoostUntil ?? 0
    this.playTimeMs = data.playTimeMs ?? 0
    this.firstBusinessPlayTimeMs = data.firstBusinessPlayTimeMs ?? null
    this.gameTimeMs = data.gameTimeMs ?? 0
    this.gamePaused = false // session-only: paused state never carries over to new sessions
    this.tutorialDone = data.tutorialDone ?? false
    this.onboardingComplete = data.onboardingComplete ?? data.tutorialDone ?? false
    this.country = data.country ?? 'tr'
    this.ipoCount = data.ipoCount ?? 0
    this.lifetimeTotalEarned = data.lifetimeTotalEarned ?? data.totalEarned ?? 0
    this.managers = { ...(data.managers ?? {}) }
    for (const p of PRODUCERS) {
      if (this.managers[p.id] === undefined) this.managers[p.id] = false
    }
    this.stock = data.stock && 'tickers' in data.stock
      ? migrateStockState(data.stock)
      : migrateLegacyStock((data.stock ?? {}) as { price?: number; shares?: number; avgBuyPrice?: number })
    this.bank = data.bank ? { ...createBankState(), ...data.bank } : createBankState()
    // Kayıttaki lastInterestTick başka oturumun saatidir (performance.now ya da eski
    // sürümlerde epoch) → her yüklemede sıfırla; tickBankInterest ilk tick'te kurar.
    this.bank.lastInterestTick = 0
    const loadedWeekly = data.weekly
    this.weekly = loadedWeekly
      ? {
          weekKey: String(loadedWeekly.weekKey ?? ''),
          eventId: loadedWeekly.eventId ?? createWeeklyState().eventId,
          progress: Math.max(0, Number(loadedWeekly.progress) || 0),
          target: Math.max(WEEKLY_EARN_MIN, Number(loadedWeekly.target) || WEEKLY_EARN_MIN),
          claimed: !!loadedWeekly.claimed,
          adDoubled: !!loadedWeekly.adDoubled,
          rewardCash: Number(loadedWeekly.rewardCash) > 0
            ? Number(loadedWeekly.rewardCash)
            : weeklyRewardCash(this.incomePerDay()),
        }
      : createWeeklyState()
    this.milestonesReached = data.milestonesReached ?? []
    this.managerDiscountActive = data.managerDiscountActive ?? false
    this.dailyGoalEarned = data.dailyGoalEarned ?? 0
    this.dailyGoalDay = data.dailyGoalDay ?? dailyGoalDayKey()
    this.dailyGoalClaimed = data.dailyGoalClaimed ?? false
    this.dailyGoalTargetSnapshot = data.dailyGoalTargetSnapshot ?? 0
    this.dailyGoalRewardSnapshot = data.dailyGoalRewardSnapshot ?? 0
    if (this.dailyGoalTargetSnapshot <= 0) this.refreshDailyGoalSnapshots()
    this.season = data.season
      ? {
          ...createSeasonState(),
          ...data.season,
          claimedTiers: [...(data.season.claimedTiers ?? [])],
          claimedPremiumTiers: [...(data.season.claimedPremiumTiers ?? [])],
          premiumUnlocked: !!data.season.premiumUnlocked,
        }
      : createSeasonState()
    this.prestigeTree = { ...(data.prestigeTree ?? {}) }
    this.managerAutoBuy = { ...(data.managerAutoBuy ?? {}) }
    this.autoBuyReservePct = typeof data.autoBuyReservePct === "number" ? data.autoBuyReservePct : 10
    for (const p of PRODUCERS) {
      if (this.managerAutoBuy[p.id] === undefined) this.managerAutoBuy[p.id] = false
    }
    this.nightEarningsSession = data.nightEarningsSession ?? 0
    this.hapticsEnabled = data.hapticsEnabled ?? true
    this.reducedMotion = data.reducedMotion ?? false
    this.removeAdsOwned = data.removeAdsOwned ?? false
    this.vipPassActive = data.vipPassActive ?? false
    if (data.lifestyle) {
      this.lifestyle = {
        ...createLifestyleState(),
        ...data.lifestyle,
        pets: [...(data.lifestyle.pets ?? [])],
        ownedResidences: [...(data.lifestyle.ownedResidences ?? [])],
        ownedVehicles: [...(data.lifestyle.ownedVehicles ?? [])],
        ownedPets: [...((data.lifestyle as { ownedPets?: OwnedPetEntry[] }).ownedPets ?? [])],
      }
      // Migrate: if old save has residence != 'kira' and no ownedResidences, backfill
      if (this.lifestyle.ownedResidences.length === 0 && this.lifestyle.residence !== 'kira') {
        this.lifestyle.ownedResidences = [{
          id: this.lifestyle.residence,
          purchasedDay: 0,
          isRenting: false,
          rentalMonthlyIncome: defaultRentalIncome(this.lifestyle.residence as ResidenceId),
        }]
      }
      if (this.lifestyle.ownedVehicles.length === 0 && this.lifestyle.vehicle !== 'yuruyus') {
        this.lifestyle.ownedVehicles = [{
          id: this.lifestyle.vehicle,
          purchasedDay: 0,
          isRenting: false,
          rentalMonthlyIncome: defaultVehicleRentalIncome(this.lifestyle.vehicle as VehicleId),
        }]
      }
    }
    this.lifeEvents = data.lifeEvents ?? []
    this.pendingConsequences = data.pendingConsequences ?? []
    this.eventChoiceHistory = data.eventChoiceHistory ?? []
    this.characterAlignment = data.characterAlignment ?? { temiz: 0, acımasız: 0, gölge: 0 }
    this.abilityCooldowns = data.abilityCooldowns ?? {}
    this.activeRivalEvents = data.activeRivalEvents ?? []
    this.lastRivalEventFiredDay = data.lastRivalEventFiredDay ?? -999
    if (data.health) {
      this.health = { ...createHealthState(), ...data.health }
    }
    this.lastAnnualSummaryYear = data.lastAnnualSummaryYear ?? -1
    this.personality = data.personality ?? null
    if (data.playerSkills) {
      this.playerSkills = {
        unlocked: [...(data.playerSkills.unlocked ?? [])],
        lifeEventsResolved: data.playerSkills.lifeEventsResolved ?? 0,
      }
    }
    this.dailyRoutineDay = data.dailyRoutineDay ?? 0
    this.dailyRoutineUsed = data.dailyRoutineUsed ?? []
    if (data.friendships) {
      this.friendships = {
        friends: (data.friendships.friends ?? []).map((f: any) => ({ ...f })),
        lastFriendshipTickDay: data.friendships.lastFriendshipTickDay ?? 0,
      }
    }
    if (data.mentorEnemy) {
      this.mentorEnemy = { ...createMentorEnemyState(), ...data.mentorEnemy }
    }
    this.legacyScore = data.legacyScore ?? 0
    this.education = data.education ?? null
    if (data.hobby) {
      this.hobby = { ...createHobbyState(), ...data.hobby }
    }
    this.ageMilestonesShown = data.ageMilestonesShown ?? []
    this.diseases = data.diseases ?? []
    this.siblings = data.siblings ?? generateSiblings()
    this.fameState = data.fameState ? { ...createFameState(), ...data.fameState } : createFameState()
    this.karma = data.karma ?? 0
    this.characterProfile = data.characterProfile ? { ...data.characterProfile } : null
    this.characterIncomeDailyBonus = data.characterIncomeDailyBonus ?? 0
    this.profileResearchBonus = data.profileResearchBonus ?? 0
    this.profileExpenseMult = data.profileExpenseMult ?? 1
    this.characterBackground = data.characterBackground ?? null
    if (!this.characterBackground && this.characterProfile?.backgroundId) {
      this.characterBackground = this.characterProfile.backgroundId
    }
    this.career = data.career ? { ...createCareerState(), ...data.career } : createCareerState()
    if (!isCareerJobId(this.career.jobId)) this.career.jobId = null
    if (!Array.isArray(this.career.actionsUsedToday)) this.career.actionsUsedToday = []
    // Normalize career to the loaded game day: if the save is from a previous day,
    // immediately reset daily action/wage counters so the screen shows a fresh day
    // without the player needing to press anything.
    ensureCareerDay(this.career, gameDay(this.gameTimeMs))
    this.reconcileStress()
    this.producerLevels = data.producerLevels ? { ...data.producerLevels } : {}
    this.tierEfficiency = data.tierEfficiency ? { ...data.tierEfficiency } : {}
    this.assetPaid = { ...(data.assetPaid ?? {}) }
    this.producerUpgrades = data.producerUpgrades
      ? Object.fromEntries(Object.entries(data.producerUpgrades).map(([k, v]) => [k, [...(v as string[])]]))
      : {}
    this.departments = data.departments
      ? { ...createDepartmentState(), ...(data.departments as Record<DepartmentId, number>) }
      : createDepartmentState()
    this.departmentTasksClaimed = Array.isArray(data.departmentTasksClaimed) ? [...data.departmentTasksClaimed] : []
    if (Array.isArray(data.netWorthHistory)) {
      this.netWorthHistory = data.netWorthHistory.slice(-60)
    }
    if (data.travel) {
      this.travel = { ...createTravelState(), ...data.travel }
    }
    this.difficulty = (['easy', 'normal', 'hard'] as const).includes(data.difficulty as 'easy' | 'normal' | 'hard')
      ? (data.difficulty as 'easy' | 'normal' | 'hard')
      : 'normal'
    this.difficultyChosen = data.difficultyChosen ?? false
    this.playerName = data.playerName ?? 'Baron'
    this.birthYear = data.birthYear ?? 0
    this.playerGender = data.playerGender === 'female' ? 'female' : 'male'
    this.forcedUnlocks = new Set(data.forcedUnlocks ?? [])
    this.illegalHeat = data.illegalHeat ?? 0
    const savedThemes = new Set<string>(data.unlockedThemes ?? ['default'])
    savedThemes.add('light')
    savedThemes.add('dark')
    this.unlockedThemes = savedThemes
    const savedTheme = (data.activeTheme ?? 'light') as ThemeId
    this.activeTheme = savedTheme === 'default' ? 'light' : savedTheme
    this.codexUnlockDates = { ...(data.codexUnlockDates ?? {}) }
    this.undergroundCooldowns = { ...(data.undergroundCooldowns ?? {}) }
    this.heatShieldUntil = data.heatShieldUntil ?? 0
    this.heatProtectionUntil = data.heatProtectionUntil ?? 0
    this.launderingUntil = data.launderingUntil ?? 0
    this.lastActiveAt = data.lastActiveAt ?? Date.now()
    const loadedOfflineAmount = Number.isFinite(data.pendingOfflineEarnings) && (data.pendingOfflineEarnings ?? 0) > 0
      ? Math.floor(data.pendingOfflineEarnings!)
      : 0
    const loadedOfflineSettlementAt = this.validRewardSettlementIdentity(data.offlineRewardSettlementAt)
    const loadedOfflinePresentedAt = this.validRewardSettlementIdentity(data.offlineRewardPresentedSettlementAt)
    this.pendingOfflineEarnings = loadedOfflineAmount > 0 && loadedOfflineSettlementAt !== null
      ? loadedOfflineAmount
      : 0
    this.offlineRewardSettlementAt = this.pendingOfflineEarnings > 0
      ? loadedOfflineSettlementAt
      : null
    this.offlineRewardPresentedSettlementAt = this.pendingOfflineEarnings > 0
      ? loadedOfflinePresentedAt
      : null
    const ob = data.offlineRewardBasis
    this.offlineBasis = this.pendingOfflineEarnings > 0 && ob && Number.isFinite(ob.gameDays) && Number.isFinite(ob.perGameDay)
      ? { gameDays: ob.gameDays, perGameDay: ob.perGameDay, ...(Number.isFinite(ob.awayMs) ? { awayMs: ob.awayMs } : {}) }
      : null
    this.comebackClaimedDay = data.comebackClaimedDay ?? null
    // ENG2-08: talep edilmemiş geri dönüş bonusu yeniden yüklemede korunur (tanımlı bir yerleşim kimliğiyle).
    const loadedComebackAt = this.validRewardSettlementIdentity((data as { comebackSettlementAt?: number | null }).comebackSettlementAt)
    const loadedComeback = Number((data as { comebackPending?: number }).comebackPending)
    if (loadedComebackAt !== null && Number.isFinite(loadedComeback) && loadedComeback > 0) {
      this.comebackPending = Math.floor(loadedComeback)
      this.comebackSettlementAt = loadedComebackAt
      this.comebackPresentedSettlementAt = this.validRewardSettlementIdentity((data as { comebackPresentedSettlementAt?: number | null }).comebackPresentedSettlementAt)
    } else {
      this.comebackPending = 0
      this.comebackSettlementAt = null
      this.comebackPresentedSettlementAt = null
    }
    this.notificationPrefs = {
      dailyReward: data.notificationPrefs?.dailyReward ?? true,
      passiveIncome: data.notificationPrefs?.passiveIncome ?? true,
      goalNear: data.notificationPrefs?.goalNear ?? true,
      webPush: data.notificationPrefs?.webPush ?? false,
    }
    this.chestPityCounter = data.chestPityCounter ?? 0
    this.chestTickets = data.chestTickets ?? 0
    this.campaign = data.campaign
      ? {
          chapterId: data.campaign.chapterId ?? 1,
          stepIndex: data.campaign.stepIndex ?? 0,
          stepProgress: data.campaign.stepProgress ?? 0,
          completedChapters: [...(data.campaign.completedChapters ?? [])],
        }
      : createCampaignState()
    this.surpriseInvestorUntil = data.surpriseInvestorUntil ?? 0
    this.surpriseInvestorDay = data.surpriseInvestorDay ?? ''
    this.seenStoryBeats = new Set(data.seenStoryBeats ?? [])
    this.earnedBadges = new Set(data.earnedBadges ?? [])
    this.raidsToday = data.raidsToday ?? 0
    this.raidsDay = data.raidsDay ?? todayKey()
    this.heatWasCritical = data.heatWasCritical ?? false
    this.heatSurvived = data.heatSurvived ?? false
    this.undergroundLawyerUsed = data.undergroundLawyerUsed ?? false
    this.comebackClaimed = data.comebackClaimed ?? false
    this.streakMilestonesClaimed = data.streakMilestonesClaimed ?? []
    this.dynasty = data.dynasty
      ? { ...data.dynasty, children: [...(data.dynasty.children ?? [])] }
      : createDynastyState()
    this.activeMarketNews = data.activeMarketNews ?? null
    this.shopBoostUntil = data.shopBoostUntil ?? 0
    this.upgradeDiscountActive = data.upgradeDiscountActive ?? false
    this.undergroundTree = data.undergroundTree ?? createUndergroundTreeState()
    this.advisorBuys = data.advisorBuys ?? 0
    this.empire = data.empire
      ? {
          football: [...(data.empire.football ?? [])],
          politics: { ...(data.empire.politics ?? createEmpireState().politics) },
          darkIndustry: { ...(data.empire.darkIndustry ?? createEmpireState().darkIndustry) },
        }
      : createEmpireState()
    this.gameStartYear = data.gameStartYear ?? 2026
    this.pendingBoosts = Array.isArray(data.pendingBoosts)
      ? data.pendingBoosts.filter((b) => b && typeof b.id === 'string' && typeof b.durationMs === 'number').map((b) => bindBoostLabel({ ...b }))
      : []
    const legacyInvestorMs = (data.surpriseInvestorUntil ?? 0) - Date.now()
    if (legacyInvestorMs > 1000) {
      this.grantPendingBoost('income_2x', legacyInvestorMs, 'Yatırımcı', '💎', 'boost_label_investor')
    }
    this.surpriseInvestorUntil = 0
    syncEmpireFromProducers(this.empire, this.producers)
    if (this.dynasty.children.length > 0) {
      this.dynasty.children = this.dynasty.children.map((c) => migrateChildRecord(c))
    }
    if (this.dynasty.playerBornGameDay === undefined) this.dynasty.playerBornGameDay = 1
    if (this.dynasty.playerStartAge === undefined) this.dynasty.playerStartAge = 18
    // H3-01/02 göçü: eski kayıtlarda doğum günleri EKONOMİ günü olarak tutulmuştu; yaş hesabı HAYAT günüyle
    // (×6) çalıştığından çocuklar doğar doğmaz yıllarca yaşlı, mirasçı olması gerekenden yaşlı görünüyordu.
    if (!this.dynasty.lifeDayBirths) {
      const toLife = (d: number) => (d > 1 ? (d - 1) * 6 + 1 : d)
      this.dynasty.playerBornGameDay = toLife(this.dynasty.playerBornGameDay)
      this.dynasty.children = this.dynasty.children.map((c) => ({ ...c, bornGameDay: toLife(c.bornGameDay) }))
      this.dynasty.lifeDayBirths = true
    }
    if (this.dynasty.lifespanNotified === undefined) this.dynasty.lifespanNotified = false
    if (this.dynasty.pendingDeath === undefined) this.dynasty.pendingDeath = null
    this.bankruptcyRecoveryPool = data.bankruptcyRecoveryPool ?? 0
    this.bankruptcyRecoveryClaimed = data.bankruptcyRecoveryClaimed ?? false
    this.bankruptcySeizedSnapshot = (data.bankruptcySeizedSnapshot ?? []).map((item) => ({ ...item }))
    this.bankruptcyReport = data.bankruptcyReport ? { ...data.bankruptcyReport } : null
    this.lastBankruptcyAt = data.lastBankruptcyAt ?? 0
    this.bankruptcyCashGraceSince = 0 // performance.now() ölçeği: oturumlar arası anlamsız
    this.reputation = data.reputation ?? REPUTATION_START
    if (data.rivals?.length) {
      this.rivals = data.rivals.map((r) => ({
        ...r,
        sectorFocus: [...r.sectorFocus],
        personality: r.personality ?? rivalDef(r.id)?.personality ?? 'conservative',
        copiedSector: r.copiedSector ?? null,
      }))
      // Yeni eklenen rakip aileleri eski kayıtlara ekle
      const fresh = createRivalsState()
      for (const def of fresh) {
        if (!this.rivals.some((r) => r.id === def.id)) this.rivals.push(def)
      }
    } else {
      this.rivals = createRivalsState()
    }
    for (const rival of this.rivals) {
      const def = rivalDef(rival.id)
      if (!def) continue
      if (!isRivalUnlocked(rival.id, this.totalEarned)) {
        rival.netWorth = def.startNetWorth
        rival.attitude = 0
        rival.copiedSector = null
      } else if (this.totalEarned < 10_000 && rival.netWorth > Math.max(def.startNetWorth * 2, 5_000)) {
        rival.netWorth = def.startNetWorth
      }
    }
    this.chronicle = data.chronicle ?? []
    this.legacyMonuments = data.legacyMonuments ?? []
    this.victoriesUnlocked = data.victoriesUnlocked ?? []
    this.victoryMechanics = data.victoryMechanics ?? []
    for (const vid of this.victoriesUnlocked) {
      const unlock = mechanicForVictory(vid)
      if (!this.victoryMechanics.includes(unlock.mechanic)) {
        this.victoryMechanics.push(unlock.mechanic)
      }
    }
    this.totalRaidsCaught = data.totalRaidsCaught ?? 0
    this.presidentSeasons = data.presidentSeasons ?? 0
    this.presidentSinceSeasonKey = data.presidentSinceSeasonKey ?? null
    this.lastWorldStageId = data.lastWorldStageId ?? currentWorldStage(netWorth(this.money, portfolioValue(this.stock), this.bank)).id
    this.childCrises = data.childCrises ?? []
    this.gazetteEntries = data.gazetteEntries ?? []
    this.activeCrisis = data.activeCrisis ?? null
    // Eski kayıtlarda bitiş zamanı yok: zamanlayıcı kayboldu, çarpan sonsuza dek takılıydı → sıfırla.
    this.crisisIncomeUntil = Number(data.crisisIncomeUntil) > Date.now() ? Number(data.crisisIncomeUntil) : 0
    this.crisisIncomeMult = this.crisisIncomeUntil > 0 ? (data.crisisIncomeMult ?? 1) : 1
    this.crisisHoldBonusUntil = data.crisisHoldBonusUntil ?? 0
    this.bankruptcyCount = data.bankruptcyCount ?? 0
    this.insurance = data.insurance ? { ...createInsuranceState(), ...data.insurance } : createInsuranceState()
    this.commodities = data.commodities ?? createCommodityMarket()
    this.investmentOffer = data.investmentOffer ? bindOfferText({ ...data.investmentOffer }) : null
    this.pendingInvestments = data.pendingInvestments ?? []
    this.franchises = data.franchises ?? []
    this.namedManagers = data.namedManagers ?? []
    // TUR14 P5: firma ataması migration-safe — eski save'de yoksa boş. Yalnız
    // gerçekten işe alınmış menajerin ataması korunur (tutarlılık).
    this.firmManagerAssignments = {}
    if (data.firmManagerAssignments && typeof data.firmManagerAssignments === 'object') {
      for (const [firmId, mgrId] of Object.entries(data.firmManagerAssignments)) {
        if (mgrId && this.namedManagers.some((m) => m.id === mgrId) && !Object.values(this.firmManagerAssignments).includes(mgrId as NamedManagerId)) {
          this.firmManagerAssignments[firmId] = mgrId as NamedManagerId
        }
      }
    }
    this.pendingRivalOffer = data.pendingRivalOffer ?? null
    this.undergroundMarketActive = data.undergroundMarketActive ?? []
    this.advisorTip = data.advisorTip ?? null
    this.advisorTipDay = data.advisorTipDay ?? 0
    this.calendarPurchaseDay = data.calendarPurchaseDay ?? ''
    this.lastCrisisGameDay = data.lastCrisisGameDay ?? 0
    this.lastInvestmentOfferDay = data.lastInvestmentOfferDay ?? 0
    this.playerTitleId = data.playerTitleId ?? 'tycoon'
    this.baronHistory = data.baronHistory ?? []
    this.baronCounter = data.baronCounter ?? 1
    this.currentBaronStartedGameDay = data.currentBaronStartedGameDay ?? 1
    this.baronLifePeakNetWorth = data.baronLifePeakNetWorth ?? this.financeNetWorth()
    this.baronLifeEarnedStart = data.baronLifeEarnedStart ?? 0
    this.baronLifeRaidsUninsured = data.baronLifeRaidsUninsured ?? 0
    this.baronLifeChildCrises = data.baronLifeChildCrises ?? 0
    this.cities = data.cities ?? createCityState()
    this.normalizeCities()
    const loadedTorpil = data.torpil?.length ? data.torpil.map((t) => ({ ...t })) : createTorpilState()
    const defaultTorpil = createTorpilState()
    this.torpil = defaultTorpil.map((def) => loadedTorpil.find((lt) => lt.id === def.id) ?? def)
    this.producerModernized = data.producerModernized ?? {}
    this.pendingUndo = data.pendingUndo ?? null
    this.eventPacing = sanitizeEventPacingState(data.eventPacing ?? null, gameDay(this.gameTimeMs))
    this.lastDisasterGameDay = data.lastDisasterGameDay ?? 0
    this.dynastyPassiveIncome = data.dynastyPassiveIncome ?? 0
    this.peakIncomePerDay = data.peakIncomePerDay ?? 0
    this.ipoOffset = Number.isFinite(data.ipoOffset) ? Number(data.ipoOffset) : 0
    this.legacyIpoRounds = Number.isFinite(data.legacyIpoRounds) ? Math.max(0, Math.floor(Number(data.legacyIpoRounds))) : 0
    this.ipoHistory = Array.isArray(data.ipoHistory)
      ? data.ipoHistory.filter((r) => r && Number.isFinite(r.round) && Number.isFinite(r.points)).map((r) => ({ round: r.round, points: r.points, value: Number(r.value) || 0, day: Number(r.day) || 0 })).slice(-IPO_HISTORY_MAX)
      : []
    this.prestigeShopPurchased = data.prestigeShopPurchased ?? []
    this.lastSaveTime = data.lastSaveTime
    this.offlineSettledUntil = Number.isFinite(data.offlineSettledUntil) ? Number(data.offlineSettledUntil) : 0
    // Gelecekteki (36 saatten ileri) high-water yanlış ayarlı saatten kalmadır: güvenme.
    if (Number.isFinite(data.wallClockHighWater) && (data.wallClockHighWater as number) <= Date.now() + 36 * 3600_000) {
      setClockFloor(data.wallClockHighWater as number)
    }
    this.isNight = isGameNight(this.gameTimeMs)
    this.dailyPlan = sanitizeDailyPlanState(data.dailyPlan ?? null)
    this.pendingDecisions = data.pendingDecisions ?? []
    this.ensureDailyGoal()
    this.firmsUnlockSeen = this.firmsPurchaseUnlocked()
    this.ensureMissions()
    // H1-11: eski kayıtta bugün üretilmiş ama oyuncunun yapamayacağı görevler (henüz ilerlemeyen) yenisiyle değişir.
    {
      const ctx = this.missionContext()
      const fresh = generateDailyMissions(this.missionsDay || 'x', ctx)
      this.missions = this.missions.map((m) => {
        if (m.claimed || m.progress > 0 || missionAllowed(m.type, ctx)) return m
        return fresh.find((f) => f.tier === m.tier && missionAllowed(f.type, ctx)) ?? fresh.find((f) => missionAllowed(f.type, ctx) && !this.missions.some((x) => x.id === f.id)) ?? m
      })
    }
    this.ensureWeekly()
    this.ensureSeason()
    this.ensureDailyPlan()
    this.migrationRefundPending = data.migrationRefund ?? null
    this.migrationItemsLoad = []
    this.migrateV4RemovedContent(data)
    this.migrateIpo2(data)
    this.migrateLifetimePrestige()
    if (data.upgradeTargetMigrated === undefined) this.migrateUnownedTargetUpgrades()
    this.finalizeMigrationRefund()
    this.restoreDayGates(data.dayGates)
    const ge = data.goldenEvent
    const geDef = ge ? EVENT_DEFS.find((e) => e.id === ge.id) : undefined
    if (ge && geDef && ge.remainingMs > 0) {
      this.activeEvent = geDef
      this.eventExpireRemainingMs = ge.remainingMs
      this.resumeEventTimers()
    }
  }
}

export { PRESTIGE_THRESHOLD }

function todayKey(): string {
  return localDayKey()
}

function yesterdayKey(): string {
  return yesterdayLocalKey()
}
