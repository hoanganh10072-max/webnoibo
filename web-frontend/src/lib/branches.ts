export const branchLabels = { HCM: "Hồ Chí Minh", HN: "Hà Nội" } as const;
export type Branch = keyof typeof branchLabels;
export const defaultBranch: Branch = "HCM";
export const branchOptions = (Object.keys(branchLabels) as Branch[]).map(
  (value) => ({
    value,
    label: branchLabels[value],
  }),
);
