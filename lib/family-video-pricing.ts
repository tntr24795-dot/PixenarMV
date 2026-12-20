// Runway Dev public pricing checked 2026-12-19. USD per output second.
// Only text and single start-frame image are enabled; unpriced input-video modes are not.
// Image fee is conservatively budgeted at $0.02 for all Hailuo 3 variants.
// HappyWan and HappyWan Prime support 2–45 output seconds at every enabled resolution.
export const FAMILY_TIERS = [
  ["h3_max_480","minimax-h3-max","h3_max","MiniMax H3 Max","480p",0.05,5,15,0,"budget",null],
  ["h3_max_768","minimax-h3-max","h3_max","MiniMax H3 Max","768p",0.08,5,15,0,"recommended",null],
  ["hailuo3_768","minimax-h3","hailuo3","MiniMax H3 / Hailuo 3","768p",0.1,5,15,0.02,"recommended",null],
  ["hailuo3_2k","minimax-h3","hailuo3","MiniMax H3 / Hailuo 3","2k",0.15,5,15,0.02,"quality",null],
  ["hailuo3_lite_480","minimax-h3-lite","hailuo3_lite","Hailuo 3 Lite","480p",0.03,5,15,0.02,"budget",null],
  ["hailuo3_lite_768","minimax-h3-lite","hailuo3_lite","Hailuo 3 Lite","768p",0.04,5,15,0.02,"budget",null],
  ["hailuo3_highspeed_480","minimax-h3-highspeed","hailuo3_highspeed","Hailuo 3 Highspeed","480p",0.04,5,15,0.02,"fast",null],
  ["hailuo3_highspeed_768","minimax-h3-highspeed","hailuo3_highspeed","Hailuo 3 Highspeed","768p",0.06,5,15,0.02,"fast",null],
  ["happywan_480","happywan","happywan","HappyWan","480p",0.05,2,45,0,"budget",null],
  ["happywan_720","happywan","happywan","HappyWan","720p",0.1,2,45,0,"recommended",null],
  ["happywan_1080","happywan","happywan","HappyWan","1080p",0.2,2,45,0,"quality",null],
  ["happywan_prime_480","happywan-prime","happywan_prime","HappyWan Prime","480p",0.068,2,45,0,"fast",null],
  ["happywan_prime_720","happywan-prime","happywan_prime","HappyWan Prime","720p",0.14,2,45,0,"fast",null],
  ["happywan_prime_1080","happywan-prime","happywan_prime","HappyWan Prime","1080p",0.28,2,45,0,"quality",null],
  ["happywan_prime_4k_sdr","happywan-prime","happywan_prime","HappyWan Prime","4k",0.51,2,45,0,"quality","sdr"],
  ["happywan_prime_4k_hdr","happywan-prime-hdr","happywan_prime","HappyWan Prime HDR","4k",0.59,2,45,0,"quality","hdr"],
] as const;
export const familyTierByIdeaId = (id: string) => FAMILY_TIERS.find(t => t[0] === id);
export const familyTierByStudioId = (id: string, resolution: string) => FAMILY_TIERS.find(t => t[1] === id && t[4] === resolution);
export const isFamilyStudioModel = (id: string) => FAMILY_TIERS.some(t => t[1] === id);
export const isHappyWanStudioModel = (id: string) => FAMILY_TIERS.some(t => t[1] === id && t[2].startsWith('happywan'));
export const sceneDurationLimit = (id: string) => isHappyWanStudioModel(id) ? 45 : 30;
export const familyRate = (tier: (typeof FAMILY_TIERS)[number], duration: number, image = false) => {
  if (!Number.isInteger(duration) || duration < tier[6] || duration > tier[7]) throw new Error('Unsupported duration.');
  return tier[5] * duration + (image ? tier[8] : 0);
};
export function quoteFamilyCost(apiCost: number, netCreditValue: number) {
  if (!Number.isFinite(apiCost) || apiCost <= 0 || !Number.isFinite(netCreditValue) || netCreditValue <= 0) throw new Error('Invalid family quote inputs');
  const costBudget = apiCost * 1.20 + .02;
  const credits = Math.ceil(costBudget / (netCreditValue * .375) - 1e-9);
  const netRevenue = credits * netCreditValue;
  const contributionMargin = 1 - costBudget / netRevenue;
  if (contributionMargin < .60) throw new Error('Minimum margin not met');
  return { credits, apiCost, costBudget, netRevenue, contributionMargin, grossMargin: contributionMargin };
}
