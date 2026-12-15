
import { signIn, signOut, useSession } from "@/lib/auth";
import { Link, NavLink, useLocation } from "react-router-dom";
import { apiFetch } from "@/lib/api";
import { getSavedDrafts } from "@/lib/draftStorage";
import { readGoogleSettings } from "@/lib/googleSettings";
import Icon from "@/components/Icon";
import { createPortal } from "react-dom";
import { useEffect, useState } from "react";
import {
  isActivityPath,
  parseSidebarOpenGroups,
  reportEntryPath,
  sidebarOpenGroupsStorageKey,
} from "@/lib/navigation";

const sidebarCountCache = new Map();
const SIDEBAR_COUNT_CACHE_MS = 15_000;
const documentToolLinks = [
  { id: "merge", title: "Merge PDF", icon: "mergePdf" },
  { id: "split", title: "Split PDF", icon: "splitPdf" },
  { id: "compress", title: "Compress PDF", icon: "compressPdf" },
  { id: "image", title: "Image to PDF", icon: "imageFile" },
  { id: "pdf-to-word", title: "PDF to Word", icon: "pdfToWord" },
  { id: "word-to-pdf", title: "Word to PDF", icon: "wordToPdf" },
];
const workspaceLinks = [
  { path: "/notes", title: "Catatan", icon: "notes" },
  { path: "/todos", title: "To Do", icon: "check" },
  { path: "/calendar", title: "Kalender", icon: "calendar" },
];

export default function AppHeader() {
  const { data: session, status, tokenExpired, error: authMessage } = useSession();
  const { pathname } = useLocation();
  const [profileImage, setProfileImage] = useState("");
  const [draftCount, setDraftCount] = useState(null);
  const [pendingCount, setPendingCount] = useState(null);
  const [countError, setCountError] = useState(false);
  const [countRefreshKey, setCountRefreshKey] = useState(0);
  const [hoveredMenu, setHoveredMenu] = useState(null);
  const [savedSidebarGroups] = useState(() => {
    try {
      return parseSidebarOpenGroups(localStorage.getItem(sidebarOpenGroupsStorageKey));
    } catch {
      return {};
    }
  });
  const [workspaceOpen, setWorkspaceOpen] = useState(
    savedSidebarGroups.workspace ?? workspaceLinks.some((item) => item.path === pathname)
  );
  const [activitiesOpen, setActivitiesOpen] = useState(
    savedSidebarGroups.activities ?? isActivityPath(pathname)
  );
  const [documentToolsOpen, setDocumentToolsOpen] = useState(
    savedSidebarGroups.documentTools ?? pathname.startsWith("/document-tools")
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem("daily-worklog-sidebar-collapsed") === "true";
    } catch {
      return false;
    }
  });
  const imageUrl = session?.user?.image || "";
  const userKey = session?.user?.email?.toLowerCase() || session?.user?.id || "";
  const documentToolTitle = documentToolLinks.find((tool) => pathname === `/document-tools/${tool.id}`)?.title;
  const pageTitle = documentToolTitle || ({
    [reportEntryPath]: "Laporan baru",
    "/pending": "Laporan tertunda",
    "/dashboard": "Dashboard",
    "/notes": "Catatan",
    "/todos": "To Do",
    "/calendar": "Kalender",
    "/reports": "Laporan",
    "/setup": "Setup Google",
    "/mini-games": "Mini Game",
    "/privacy-policy": "Kebijakan Privasi",
    "/terms-of-service": "Ketentuan Layanan",
  }[pathname] || "Daily Worklog");
  const activityMenuOpen = activitiesOpen || isActivityPath(pathname);
  const workspaceMenuOpen = workspaceOpen || workspaceLinks.some((item) => item.path === pathname);
  const documentToolsMenuOpen = documentToolsOpen || pathname.startsWith("/document-tools");

  function showMenuTooltip(event) {
    if (!sidebarCollapsed) return;
    const menuItem = event.target.closest?.(".nav-link[data-tooltip]");
    if (!menuItem || !event.currentTarget.contains(menuItem)) return;
    const rect = menuItem.getBoundingClientRect();
    const tooltip = {
      target: menuItem,
      label: menuItem.dataset.tooltip,
      detail: menuItem.dataset.tooltipDetail,
      left: rect.right + 10,
      top: Math.min(rect.top + rect.height / 2, window.innerHeight - 36),
    };
    setHoveredMenu((current) => current?.target === menuItem ? current : tooltip);
  }

  useEffect(() => {
    if (workspaceLinks.some((item) => item.path === pathname)) setWorkspaceOpen(true);
  }, [pathname]);

  useEffect(() => {
    if (!sidebarCollapsed) setHoveredMenu(null);
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (isActivityPath(pathname)) setActivitiesOpen(true);
  }, [pathname]);

  useEffect(() => {
    if (pathname.startsWith("/document-tools")) setDocumentToolsOpen(true);
  }, [pathname]);

  useEffect(() => {
    try {
      localStorage.setItem(sidebarOpenGroupsStorageKey, JSON.stringify({
        workspace: workspaceOpen,
        activities: activitiesOpen,
        documentTools: documentToolsOpen,
      }));
    } catch {
      // Sidebar tetap berfungsi jika browser storage tidak tersedia.
    }
  }, [activitiesOpen, documentToolsOpen, workspaceOpen]);

  useEffect(() => {
    document.body.classList.toggle("sidebar-collapsed", sidebarCollapsed);
    try {
      localStorage.setItem("daily-worklog-sidebar-collapsed", String(sidebarCollapsed));
    } catch (error) {
      console.error("Preferensi sidebar tidak dapat disimpan.", error);
    }
    return () => document.body.classList.remove("sidebar-collapsed");
  }, [sidebarCollapsed]);

  useEffect(() => {
    let cancelled = false;

    async function refreshCounts(force = false) {
      setCountError(false);
      const settings = session?.user?.email ? readGoogleSettings(session.user.email) : null;
      const cacheKey = `${session?.user?.email?.toLowerCase() || "guest"}:${settings?.spreadsheetId || "none"}`;
      const cached = sidebarCountCache.get(cacheKey);
      if (!force && cached && Date.now() - cached.updatedAt < SIDEBAR_COUNT_CACHE_MS) {
        setDraftCount(cached.draftCount);
        setPendingCount(cached.pendingCount);
        return;
      }

      let currentDraftCount = null;
      try {
        const drafts = await getSavedDrafts();
        currentDraftCount = drafts.length;
        if (!cancelled) setDraftCount(currentDraftCount);
      } catch (error) {
        console.error("Jumlah draft tidak dapat dimuat.", error);
        if (!cancelled) {
          setDraftCount(null);
          setCountError(true);
        }
      }

      if (!session?.user?.email) {
        sidebarCountCache.set(cacheKey, {
          draftCount: currentDraftCount,
          pendingCount: 0,
          updatedAt: Date.now(),
        });
        if (!cancelled) setPendingCount(0);
        return;
      }

      if (!settings?.spreadsheetId) {
        sidebarCountCache.set(cacheKey, {
          draftCount: currentDraftCount,
          pendingCount: 0,
          updatedAt: Date.now(),
        });
        if (!cancelled) setPendingCount(0);
        return;
      }

      try {
        const response = await apiFetch(`/api/dashboard?spreadsheetId=${encodeURIComponent(settings.spreadsheetId)}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Gagal memuat jumlah laporan tertunda.");
        if (!Array.isArray(data.worklogs)) throw new Error("Format data laporan tidak valid.");
        const counts = {
          draftCount: currentDraftCount,
          pendingCount: data.worklogs.filter((item) => !item.tglSelesai).length,
          updatedAt: Date.now(),
        };
        sidebarCountCache.set(cacheKey, counts);
        if (!cancelled) {
          setDraftCount(counts.draftCount);
          setPendingCount(counts.pendingCount);
        }
      } catch (error) {
        console.error("Jumlah laporan tertunda tidak dapat dimuat.", error);
        if (!cancelled) {
          setPendingCount(null);
          setCountError(true);
        }
      }
    }

    if (status !== "loading") void refreshCounts();
    const handleCountsUpdated = () => void refreshCounts(true);
    window.addEventListener("daily-worklog:counts-updated", handleCountsUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener("daily-worklog:counts-updated", handleCountsUpdated);
    };
  }, [countRefreshKey, session?.user?.email, status]);

  useEffect(() => {
    setProfileImage("");
    if (!imageUrl || !userKey) return;

    const cacheKey = `daily-worklog-profile-image:${userKey}`;
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (cached?.url === imageUrl) {
        if (cached.dataUrl) setProfileImage(cached.dataUrl);
        if (cached.dataUrl || cached.retryAfter > Date.now()) return;
      }
    } catch {}

    let cancelled = false;
    async function cacheProfileImage() {
      try {
        const response = await fetch(imageUrl, { cache: "force-cache", mode: "cors" });
        if (!response.ok) throw new Error("Foto profil tidak tersedia.");
        const imageBlob = await response.blob();
        if (!imageBlob.type.startsWith("image/") || imageBlob.size > 512 * 1024) {
          throw new Error("Ukuran atau format foto profil tidak valid.");
        }
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(imageBlob);
        });
        if (cancelled) return;
        localStorage.setItem(cacheKey, JSON.stringify({ url: imageUrl, dataUrl }));
        setProfileImage(dataUrl);
      } catch {
        if (!cancelled) {
          try {
            localStorage.setItem(cacheKey, JSON.stringify({
              url: imageUrl,
              unavailable: true,
              retryAfter: Date.now() + 60 * 60 * 1000,
            }));
          } catch {
            // Keep the initials fallback if browser storage is unavailable.
          }
        }
      }
    }

    void cacheProfileImage();
    return () => { cancelled = true; };
  }, [imageUrl, userKey]);

  return (
    <>
      <aside className={`workspace-sidebar${sidebarCollapsed ? " is-collapsed" : ""}`}>
        <Link to="/dashboard" className="brand-link" aria-label="Daily Worklog beranda">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="Logo Daily Worklog" className="brand-symbol" />
          <span className="brand-copy">
            <span className="brand-overline">CONSULTANT IT · WORKLOG</span>
            <strong>Daily Worklog</strong>
          </span>
        </Link>

        <span className="sidebar-section-label">Menu</span>
        <nav
          className="main-navigation"
          aria-label="Navigasi utama"
          onMouseOver={showMenuTooltip}
          onMouseLeave={() => setHoveredMenu(null)}
          onFocusCapture={showMenuTooltip}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setHoveredMenu(null);
          }}
          onScroll={() => setHoveredMenu(null)}
        >
          <NavLink aria-label="Dashboard" data-tooltip={sidebarCollapsed ? "Dashboard" : undefined} to="/dashboard" className={({ isActive }) => `nav-link${isActive ? " is-active" : ""}`}>
            <Icon name="dashboard" className="sidebar-nav-icon" />
            <span>Dashboard</span>
          </NavLink>
          <div className={`nav-group workspace-nav-group${workspaceLinks.some((item) => item.path === pathname) ? " has-active-child" : ""}`}>
            <button
              type="button"
              className="nav-link nav-group-toggle"
              aria-label="Workspace"
              data-tooltip={sidebarCollapsed ? "Workspace" : undefined}
              data-tooltip-detail={sidebarCollapsed ? `Berisi ${workspaceLinks.length} pilihan` : undefined}
              aria-expanded={workspaceMenuOpen}
              aria-controls="workspace-submenu"
              onClick={() => setWorkspaceOpen((open) => !open)}
            >
              <Icon name="workspace" className="sidebar-nav-icon" />
              <span>Workspace</span>
              <Icon name="chevronDown" className={`nav-chevron${workspaceMenuOpen ? " is-open" : ""}`} size={16} />
            </button>
            {workspaceMenuOpen && (
              <div className="nav-submenu" id="workspace-submenu">
                {workspaceLinks.map((item) => (
                  <NavLink
                    key={item.path}
                    aria-label={item.title}
                    data-tooltip={sidebarCollapsed ? item.title : undefined}
                    to={item.path}
                    className={({ isActive }) => `nav-link${isActive ? " is-active" : ""}`}
                  >
                    <Icon name={item.icon} className="sidebar-subnav-marker" size={16} />
                    <span>{item.title}</span>
                  </NavLink>
                ))}
              </div>
            )}
          </div>
          <div className={`nav-group${pathname === reportEntryPath || pathname === "/pending" ? " has-active-child" : ""}`}>
            <button
              type="button"
              className="nav-link nav-group-toggle"
              aria-label="Aktivitas"
              data-tooltip={sidebarCollapsed ? "Aktivitas" : undefined}
              data-tooltip-detail={sidebarCollapsed ? "Berisi 2 pilihan" : undefined}
              aria-expanded={activityMenuOpen}
              aria-controls="activity-submenu"
              onClick={() => setActivitiesOpen((open) => !open)}
            >
              <Icon name="activity" className="sidebar-nav-icon" />
              <span>Aktivitas</span>
              <Icon name="chevronDown" className={`nav-chevron${activityMenuOpen ? " is-open" : ""}`} size={16} />
            </button>
            {activityMenuOpen && (
              <div className="nav-submenu" id="activity-submenu">
                <NavLink aria-label={`Input laporan, ${draftCount ?? "jumlah tidak diketahui"} draft sementara`} data-tooltip={sidebarCollapsed ? "Input laporan" : undefined} end to={reportEntryPath} className={({ isActive }) => `nav-link${isActive ? " is-active" : ""}`}>
                  <Icon name="plus" className="sidebar-subnav-marker" size={16} />
                  <span>Input laporan</span>
                  <span className="nav-badge" aria-label={`${draftCount ?? "tidak diketahui"} draft sementara`}>
                    {draftCount ?? "—"}
                  </span>
                </NavLink>
                <NavLink aria-label={`Laporan tertunda, ${pendingCount ?? "jumlah tidak diketahui"} laporan`} data-tooltip={sidebarCollapsed ? "Laporan tertunda" : undefined} to="/pending" className={({ isActive }) => `nav-link${isActive ? " is-active" : ""}`}>
                  <Icon name="clock" className="sidebar-subnav-marker" size={16} />
                  <span>Laporan tertunda</span>
                  <span className="nav-badge is-pending" aria-label={`${pendingCount ?? "tidak diketahui"} laporan tertunda`}>
                    {pendingCount ?? "—"}
                  </span>
                </NavLink>
              </div>
            )}
          </div>
          <NavLink aria-label="Laporan" data-tooltip={sidebarCollapsed ? "Laporan" : undefined} to="/reports" className={({ isActive }) => `nav-link${isActive ? " is-active" : ""}`}>
            <Icon name="reports" className="sidebar-nav-icon" />
            <span>Laporan</span>
          </NavLink>
          <NavLink aria-label="Mini Game" data-tooltip={sidebarCollapsed ? "Mini Game" : undefined} to="/mini-games" className={({ isActive }) => `nav-link${isActive ? " is-active" : ""}`}>
            <Icon name="gamepad" className="sidebar-nav-icon" />
            <span>Mini Game</span>
          </NavLink>
          <div className={`nav-group${pathname.startsWith("/document-tools") ? " has-active-child" : ""}`}>
            <button
              type="button"
              className={`nav-link nav-group-toggle${pathname === "/document-tools" ? " is-active" : ""}`}
              aria-label="Document Tools"
              data-tooltip={sidebarCollapsed ? "Document Tools" : undefined}
              data-tooltip-detail={sidebarCollapsed ? `Berisi ${documentToolLinks.length} pilihan` : undefined}
              aria-expanded={documentToolsMenuOpen}
              aria-controls="document-tools-submenu"
              onClick={() => setDocumentToolsOpen((open) => !open)}
            >
              <Icon name="documents" className="sidebar-nav-icon" />
              <span>Document Tools</span>
              <Icon name="chevronDown" className={`nav-chevron${documentToolsMenuOpen ? " is-open" : ""}`} size={16} />
            </button>
            {documentToolsMenuOpen && (
              <div className="nav-submenu" id="document-tools-submenu">
                {documentToolLinks.map((tool) => (
                  <NavLink
                    key={tool.id}
                    aria-label={tool.title}
                    data-tooltip={sidebarCollapsed ? tool.title : undefined}
                    to={`/document-tools/${tool.id}`}
                    className={({ isActive }) => `nav-link${isActive ? " is-active" : ""}`}
                  >
                    <Icon name={tool.icon} className="sidebar-subnav-marker" size={16} />
                    <span>{tool.title}</span>
                  </NavLink>
                ))}
              </div>
            )}
          </div>
          <NavLink aria-label="Setup Google" data-tooltip={sidebarCollapsed ? "Setup Google" : undefined} to="/setup" className={({ isActive }) => `nav-link${isActive ? " is-active" : ""}`}>
            <Icon name="settings" className="sidebar-nav-icon" />
            <span>Setup Google</span>
          </NavLink>
        </nav>

        <div className="sidebar-footer">
          <span className="connection-dot" />
          <span>{session ? "Google tersambung" : "Masuk untuk sinkronisasi"}</span>
          {/* {countError && <span className="sidebar-count-error" role="status">Jumlah laporan tidak dapat dimuat.</span>} */}
          <span className="sidebar-copyright"><strong>© {new Date().getFullYear()}  AHMAD SELO ABADI</strong></span>
        </div>
      </aside>

      {hoveredMenu && createPortal(
        <div
          className="sidebar-hover-tooltip"
          role="tooltip"
          style={{ left: `${hoveredMenu.left}px`, top: `${hoveredMenu.top}px` }}
        >
          <strong>{hoveredMenu.label}</strong>
          {hoveredMenu.detail && <span>{hoveredMenu.detail}</span>}
        </div>,
        document.body
      )}

      <header className="workspace-mainbar">
        <button
          type="button"
          className="sidebar-toggle"
          aria-label={sidebarCollapsed ? "Buka sidebar" : "Tutup sidebar"}
          aria-expanded={!sidebarCollapsed}
          onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
        >
          <Icon name={sidebarCollapsed ? "panelOpen" : "panelClose"} size={18} />
        </button>
        {/* {countError && (
          <div className="workspace-data-alert" role="alert">
            <span>Jumlah laporan tidak dapat dimuat.</span>
            <button type="button" onClick={() => setCountRefreshKey((current) => current + 1)}>
              Coba lagi
            </button>
          </div>
        )} */}
        <div className="topbar-actions">
          {authMessage && <span className="session-loading" role="alert">{authMessage}</span>}
          {status === "loading" ? (
            <span className="session-loading">Memeriksa sesi</span>
          ) : session ? (
            <div className="user-controls">
              <div className="user-avatar" aria-hidden="true">
                {profileImage ? (
                  <img src={profileImage} alt="" />
                ) : (
                  (session.user.name || session.user.email || "U").slice(0, 1).toUpperCase()
                )}
              </div>
              <div className="user-copy">
                <strong>{session.user.name}</strong>
                <span>{session.user.email}</span>
              </div>
              {tokenExpired && (
                <button className="session-button sign-in-button" onClick={() => signIn("google")}>
                  Sambungkan ulang
                </button>
              )}
              <button className="session-button" onClick={() => signOut()}>Keluar</button>
            </div>
          ) : (
            <span className="session-loading">Belum masuk</span>
          )}
        </div>
      </header>
    </>
  );
}
