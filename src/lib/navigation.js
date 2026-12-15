export const reportEntryPath = "/laporan baru";
export const activityPaths = [reportEntryPath, "/pending"];
export const sidebarOpenGroupsStorageKey = "daily-worklog-sidebar-open-groups";

export function parseSidebarOpenGroups(value) {
  try {
    const parsed = JSON.parse(value || "null");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function isActivityPath(pathname) {
  return activityPaths.includes(pathname);
}
