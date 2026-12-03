"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";

const LOCKOUT_STORAGE_KEY = "agvs_admin_lockout_state";

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [inputUnlocked, setInputUnlocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [attemptsHint, setAttemptsHint] = useState("");
  const [lockedUntilMs, setLockedUntilMs] = useState<number | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [lockoutStage, setLockoutStage] = useState<number>(0);

  // Clear any legacy saved admin email and restore any active lockout countdown UI mirror
  useEffect(() => {
    try {
      if (typeof window !== "undefined") {
        localStorage.removeItem("admin_saved_email");
        const savedLock = sessionStorage.getItem(LOCKOUT_STORAGE_KEY);
        if (savedLock) {
          const parsed = JSON.parse(savedLock);
          const until = Number(parsed?.lockedUntilMs || 0);
          if (until > Date.now()) {
            setLockedUntilMs(until);
            setLockoutStage(Number(parsed?.lockoutStage || 1));
            setRemainingSeconds(Math.max(1, Math.ceil((until - Date.now()) / 1000)));
          } else {
            sessionStorage.removeItem(LOCKOUT_STORAGE_KEY);
          }
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Live 1-second countdown timer while locked
  useEffect(() => {
    if (!lockedUntilMs) {
      setRemainingSeconds(0);
      return;
    }

    const tick = () => {
      const diffSec = Math.ceil((lockedUntilMs - Date.now()) / 1000);
      if (diffSec <= 0) {
        setLockedUntilMs(null);
        setRemainingSeconds(0);
        setError("");
        const nextAllowed = lockoutStage === 1 ? 4 : 3;
        const nextLockMin = lockoutStage === 1 ? 15 : lockoutStage === 2 ? 30 : 60;
        setAttemptsHint(
          `લોક સમય પૂર્ણ થયો છે. હવે ${nextAllowed} ખોટા પ્રયાસો પર ${nextLockMin} મિનિટ માટે લોક થશે. (Lock expired. ${nextAllowed} attempts allowed before a ${nextLockMin}-minute lock.)`,
        );
        try {
          sessionStorage.removeItem(LOCKOUT_STORAGE_KEY);
        } catch {}
      } else {
        setRemainingSeconds(diffSec);
      }
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [lockedUntilMs, lockoutStage]);

  const isLocked = lockedUntilMs !== null && remainingSeconds > 0;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked || loading) return;

    setLoading(true);
    setError("");
    setAttemptsHint("");

    try {
      if (email.trim() && password.trim()) {
        const { adminApi } = await import("../../../lib/admin-api");
        const data = await adminApi.login(email.trim(), password);

        if (typeof window !== "undefined") {
          localStorage.removeItem("admin_saved_email");
          sessionStorage.removeItem(LOCKOUT_STORAGE_KEY);
          localStorage.setItem("adminUser", JSON.stringify(data.user));
          if (data.accessToken) {
            localStorage.setItem("adminToken", data.accessToken);
          }
        }
        setPassword("");
        setShowPassword(false);

        const isSuperAdmin = data.user?.role === "SUPER_ADMIN";
        const userPerms: string[] = Array.isArray(data.user?.permissions) ? data.user.permissions : [];

        if (isSuperAdmin || userPerms.includes("dashboard")) {
          router.push("/admin/dashboard");
        } else if (userPerms.length > 0) {
          const SECTION_ROUTE_MAP: Record<string, string> = {
            verifications: "/admin/verifications",
            users: "/admin/users",
            profiles: "/admin/profiles",
            government_employees: "/admin/government-employees",
            matches: "/admin/matches",
            education: "/admin/education",
            locations: "/admin/locations",
            services: "/admin/services",
            pavan_prernadata: "/admin/pavan-prernadata",
            samaj_super_stars: "/admin/samaj-super-stars",
            samaj_ratna: "/admin/samaj-ratna",
            home_screen: "/admin/home-screen",
            advertisements: "/admin/advertisements",
            notifications: "/admin/notifications",
            reports: "/admin/reports",
            otp_analytics: "/admin/otp-analytics",
            settings: "/admin/settings",
          };
          const target = SECTION_ROUTE_MAP[userPerms[0]] || "/admin/dashboard";
          router.push(target);
        } else {
          router.push("/admin/dashboard");
        }
      } else {
        setError("Please enter valid administrator credentials.");
      }
    } catch (err: any) {
      // Always clear and re-mask password after failed attempt
      setPassword("");
      setShowPassword(false);

      if (err?.statusCode === 429 || err?.lockedUntil || err?.remainingSeconds) {
        const untilMs = err.lockedUntil
          ? new Date(err.lockedUntil).getTime()
          : Date.now() + Number(err.remainingSeconds || 300) * 1000;
        const stage = Number(err.lockoutStage || 1);
        setLockedUntilMs(untilMs);
        setLockoutStage(stage);
        setRemainingSeconds(Math.max(1, Math.ceil((untilMs - Date.now()) / 1000)));
        setError(err.message || "Too many failed attempts. Login temporarily locked.");
        try {
          sessionStorage.setItem(
            LOCKOUT_STORAGE_KEY,
            JSON.stringify({ lockedUntilMs: untilMs, lockoutStage: stage }),
          );
        } catch {}
      } else {
        setError(err?.message || "Unable to connect to authentication services.");
        if (typeof err?.remainingAttempts === "number" && typeof err?.nextLockoutMinutes === "number") {
          setAttemptsHint(
            `બાકી પ્રયાસો: ${err.remainingAttempts} / ${err.maxAttempts || 5} (${err.nextLockoutMinutes} મિનિટ લોક પહેલાં) — ${err.remainingAttempts} attempt${err.remainingAttempts > 1 ? "s" : ""} remaining before ${err.nextLockoutMinutes}-minute lock.`,
          );
        }
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        backgroundColor: "#061224",
        color: "#ffffff",
        fontFamily: "'Inter', system-ui, sans-serif",
        boxSizing: "border-box",
      }}
      className="flex justify-center items-center w-full relative p-6"
    >
      {/* Background Radial Glow */}
      <div
        style={{
          top: "-100px",
          left: "-100px",
          width: "400px",
          height: "400px",
          background: "radial-gradient(circle, rgba(212, 175, 55, 0.15) 0%, rgba(0, 0, 0, 0) 70%)",
          pointerEvents: "none",
        }}
        className="absolute rounded-full"
      />
      <div
        style={{
          bottom: "-100px",
          right: "-100px",
          width: "400px",
          height: "400px",
          background: "radial-gradient(circle, rgba(153, 125, 32, 0.2) 0%, rgba(0, 0, 0, 0) 70%)",
          pointerEvents: "none",
        }}
        className="absolute rounded-full"
      />

      {/* Main Login Card */}
      <div
        style={{
          maxWidth: "460px",
          backgroundColor: "#0F2243",
          border: "1.5px solid rgba(212, 175, 55, 0.4)",
          borderRadius: "24px",
          padding: "40px 32px",
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.7), 0 0 30px rgba(212, 175, 55, 0.1)",
          zIndex: 10,
          boxSizing: "border-box",
        }}
        className="w-full relative"
      >
        {/* Top Gold Accent Bar */}
        <div
          style={{
            height: "6px",
            background: "linear-gradient(90deg, #D4AF37 0%, #F3E5AB 50%, #C59B27 100%)",
            borderTopLeftRadius: "24px",
            borderTopRightRadius: "24px",
          }}
          className="absolute top-0 left-0 right-0"
        />

        {/* Brand Icon Header */}
        <div style={{ marginBottom: "28px", marginTop: "8px" }} className="text-center">
          <div
            style={{
              width: "72px",
              height: "72px",
              color: "#000000",
              fontWeight: 900,
              fontSize: "36px",
              margin: "0 auto 16px auto",
              boxShadow: "0 0 25px rgba(212, 175, 55, 0.5)",
              border: "2px solid #FFE899",
            }}
            className="flex justify-center items-center rounded-full bg-gradient-to-br from-admin-gold via-admin-gold-light to-admin-gold-border"
          >
            V
          </div>
          <h1
            style={{ fontSize: "22px", fontWeight: 900, letterSpacing: "2px", margin: "0 0 4px 0" }}
            className="uppercase text-admin-gold"
          >
            VANKAR SAMAJ
          </h1>
          <p
            style={{ color: "rgba(243, 229, 171, 0.9)", letterSpacing: "1.5px", margin: 0 }}
            className="font-bold uppercase text-xs"
          >
            Matrimony Admin Control Center
          </p>
        </div>

        {/* Active Security Lockout Banner */}
        {isLocked && (
          <div
            style={{
              marginBottom: "20px",
              padding: "14px 16px",
              backgroundColor: "rgba(127, 29, 29, 0.85)",
              border: "1.5px solid rgba(248, 113, 113, 0.7)",
              color: "#fee2e2",
              borderRadius: "14px",
            }}
            className="text-center"
          >
            <div style={{ fontSize: "13.5px", fontWeight: 800, marginBottom: "6px" }}>
              🔒 લોગિન સુરક્ષા માટે લોક છે (Login Temporarily Locked)
            </div>
            <div
              style={{
                fontSize: "24px",
                fontWeight: 900,
                letterSpacing: "2px",
                color: "#FDE68A",
                marginBottom: "4px",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {formatCountdown(remainingSeconds)}
            </div>
            <div style={{ fontSize: "11.5px", color: "#fecaca", lineHeight: 1.4 }}>
              વધુ પડતા ખોટા પ્રયાસોના કારણે લોગિન અસ્થાયી રૂપે બંધ છે. ટાઈમર પૂર્ણ થયા પછી ફરી પ્રયાસ કરો.
            </div>
          </div>
        )}

        {/* Standard Error Banner */}
        {!isLocked && error && (
          <div
            style={{
              marginBottom: "14px",
              padding: "12px 16px",
              backgroundColor: "rgba(136, 19, 55, 0.8)",
              border: "1px solid rgba(244, 63, 94, 0.5)",
              color: "#fecdd3",
            }}
            className="text-center font-bold text-[13px] rounded-xl"
          >
            ⚠️ {error}
          </div>
        )}

        {/* Remaining Attempts Security Warning */}
        {!isLocked && attemptsHint && (
          <div
            style={{
              marginBottom: "18px",
              padding: "10px 14px",
              backgroundColor: "rgba(146, 64, 14, 0.45)",
              border: "1px solid rgba(251, 191, 36, 0.55)",
              color: "#fde68a",
            }}
            className="text-center font-semibold text-[12px] rounded-xl"
          >
            🛡️ {attemptsHint}
          </div>
        )}

        <form onSubmit={handleLogin} autoComplete="off" style={{ gap: "20px" }} className="flex flex-col">
          {/* Email Field — Manual entry only (autofill blocked) */}
          <div>
            <label
              htmlFor="admin_manual_id"
              style={{ display: "block", marginBottom: "8px" }}
              className="font-extrabold uppercase text-admin-gold text-xs tracking-[1px]"
            >
              Admin Email / Username *
            </label>
            <div className="relative">
              <span
                style={{ left: "14px", top: "50%", transform: "translateY(-50%)" }}
                className="absolute text-base"
              >
                ✉️
              </span>
              <input
                type="text"
                inputMode="email"
                required
                disabled={isLocked}
                readOnly={!inputUnlocked}
                onFocus={() => setInputUnlocked(true)}
                onMouseDown={() => setInputUnlocked(true)}
                onTouchStart={() => setInputUnlocked(true)}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{
                  width: "100%",
                  backgroundColor: isLocked ? "#09172E" : "#041026",
                  border: "1.5px solid rgba(153, 125, 32, 0.5)",
                  borderRadius: "14px",
                  padding: "14px 16px 14px 44px",
                  fontSize: "14px",
                  color: "#ffffff",
                  fontWeight: 600,
                  outline: "none",
                  boxSizing: "border-box",
                  opacity: isLocked ? 0.6 : 1,
                }}
                placeholder="Type admin email manually"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                name="admin_manual_id"
                id="admin_manual_id"
              />
            </div>
          </div>

          {/* Password Field — Manual entry only (masked by default, autofill blocked) */}
          <div>
            <label
              htmlFor="admin_manual_secret"
              style={{ display: "block", marginBottom: "8px" }}
              className="font-extrabold uppercase text-admin-gold text-xs tracking-[1px]"
            >
              Password *
            </label>
            <div className="relative">
              <span
                style={{ left: "14px", top: "50%", transform: "translateY(-50%)" }}
                className="absolute text-base"
              >
                🔒
              </span>
              <input
                type={showPassword ? "text" : "password"}
                required
                disabled={isLocked}
                readOnly={!inputUnlocked}
                onFocus={() => setInputUnlocked(true)}
                onMouseDown={() => setInputUnlocked(true)}
                onTouchStart={() => setInputUnlocked(true)}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{
                  width: "100%",
                  backgroundColor: isLocked ? "#09172E" : "#041026",
                  border: "1.5px solid rgba(153, 125, 32, 0.5)",
                  borderRadius: "14px",
                  padding: "14px 54px 14px 44px",
                  fontSize: "14px",
                  color: "#ffffff",
                  fontWeight: 600,
                  outline: "none",
                  boxSizing: "border-box",
                  opacity: isLocked ? 0.6 : 1,
                }}
                placeholder="Type password manually"
                autoComplete="new-password"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                name="admin_manual_secret"
                id="admin_manual_secret"
              />
              <button
                type="button"
                disabled={isLocked}
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  position: "absolute",
                  right: "14px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  background: "none",
                  border: "none",
                  color: "#AAB7C8",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: isLocked ? "not-allowed" : "pointer",
                }}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={loading || isLocked}
            style={{
              padding: "16px 24px",
              borderRadius: "14px",
              background: isLocked
                ? "linear-gradient(90deg, #475569 0%, #64748b 100%)"
                : "linear-gradient(90deg, #D4AF37 0%, #F3E5AB 50%, #C59B27 100%)",
              color: isLocked ? "#e2e8f0" : "#000000",
              fontWeight: 900,
              letterSpacing: "1.5px",
              boxShadow: isLocked ? "none" : "0 0 20px rgba(212, 175, 55, 0.4)",
              marginTop: "8px",
              cursor: loading || isLocked ? "not-allowed" : "pointer",
            }}
            className="w-full uppercase text-sm border-none"
          >
            {isLocked
              ? `🔒 Locked (${formatCountdown(remainingSeconds)})`
              : loading
                ? "Authenticating..."
                : "🔑 Sign In to Admin Control Center"}
          </button>
        </form>

        {/* Footer */}
        <div
          style={{ marginTop: "28px", borderTop: "1px solid rgba(153, 125, 32, 0.2)", paddingTop: "16px" }}
          className="text-center"
        >
          <p style={{ color: "rgba(170, 183, 200, 0.7)", margin: 0 }} className="font-semibold text-[11px]">
            Protected Matrimonial Control Center © 2026 All Gujarat Vankar Samaj
          </p>
        </div>
      </div>
    </div>
  );
}
