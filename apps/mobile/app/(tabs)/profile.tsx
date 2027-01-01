import { KeyboardFormScrollView } from "@/components/KeyboardForm";
import AccountSettings from "@/components/AccountSettings";
import PersonalInformation from "@/components/PersonalInformation";
import { BMI_NOTE, calculateBmi, validBodyFat, validHeight, validWeight } from "@/lib/personalFitness";
import { saveFitnessBodyStats } from "@/lib/personalFitnessData";
import FitnessPhases from "@/components/FitnessPhases";
import EditHeightModal, { HeightForm } from "@/components/EditHeightModal";
import LogBodyWeightModal from "@/components/LogBodyWeightModal";
import ThemedAlert from "@/components/ThemedAlert";
import { SAVED_EMAIL_KEY } from "@/lib/authRecovery";
import { toLocalDateKey } from "@/lib/dates";
import { refreshDailyActivity } from "@/lib/dailyActivity";
import { isOnline } from "@/lib/offlineCardio";
import { cacheOfflineUser, resolveOfflineUserId } from "@/lib/offlineUser";
import {
  cacheBodyStats,
  loadBodyWeightLogs,
  loadOfflineProfileFallback,
  type BodyWeightLogRecord,
} from "@/lib/offlineWeight";
import { supabase } from "@/lib/supabase";
import { AppTheme, useTheme } from "@/lib/theme";
import { useFocusEffect, useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { BarChart3, Ruler, Scale, UserRound } from "lucide-react-native";
import { useCallback, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  AppState,
  Pressable,
  RefreshControl,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type BodyStats = {
  id: string;
  user_id: string;
  height_cm: number | null;
  created_at?: string;
  updated_at?: string | null;
};

type UserDetails = {
  id: string;
  email: string;
  display_name: string;
};

async function cacheConfirmedEmail(userId: string, previous: string, email: string) {
  await cacheOfflineUser({ id: userId, email });
  if (previous && (await SecureStore.getItemAsync(SAVED_EMAIL_KEY)) === previous) {
    await SecureStore.setItemAsync(SAVED_EMAIL_KEY, email);
  }
}

function formatLogDate(value?: string | null) {
  if (!value) return "No log yet";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatNumber(value?: number | null, unit = "") {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return "--";
  }

  return `${Number(value).toFixed(Number(value) % 1 === 0 ? 0 : 1)}${unit}`;
}

export default function ProfileScreen() {
  const theme = useTheme();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingHeight, setSavingHeight] = useState(false);
  const savingHeightRef = useRef(false);
  const [weightEditor, setWeightEditor] = useState<{ row?: BodyWeightLogRecord } | null>(null);
  const [editHeightVisible, setEditHeightVisible] = useState(false);
  const [bodyStats, setBodyStats] = useState<BodyStats | null>(null);
  const [bodyWeightLog, setBodyWeightLog] = useState<BodyWeightLogRecord | null>(
    null,
  );
  const [bodyFatLog, setBodyFatLog] = useState<BodyWeightLogRecord | null>(null);
  const bmi = calculateBmi(bodyWeightLog?.weight_kg, bodyStats?.height_cm);
  const [userDetails, setUserDetails] = useState<UserDetails | null>(null);

  const [alertOpen, setAlertOpen] = useState(false);
  const [alertTitle, setAlertTitle] = useState("");
  const [alertMessage, setAlertMessage] = useState("");
  const [alertDanger, setAlertDanger] = useState(false);

  function showAlert(title: string, message: string, danger = false) {
    setAlertTitle(title);
    setAlertMessage(message);
    setAlertDanger(danger);
    setAlertOpen(true);
  }

  async function loadProfile() {
    const online = await isOnline();
    const userId = await resolveOfflineUserId();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const fallback = await loadOfflineProfileFallback();

    if (!userId) {
      setUserDetails(null);
      setBodyStats(null);
      setBodyWeightLog(null);
      setBodyFatLog(null);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    setUserDetails({
      id: userId,
      email: session?.user.email || fallback.email || "",
      display_name:
        session?.user.user_metadata?.display_name ||
        session?.user.user_metadata?.full_name ||
        "mxrvs athlete",
    });

    const [stats, weightLogs] = await Promise.all([
      online ? supabase.from("body_stats").select("id,user_id,height_cm,created_at,updated_at").eq("user_id", userId)
        .order("created_at", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).limit(1).maybeSingle() : null,
      loadBodyWeightLogs(),
    ]);
    const nextStats = (stats?.data ?? fallback.stats) as BodyStats | null;
    const today = toLocalDateKey();
    const latest = weightLogs.find((log) => log.date <= today && validWeight(log.weight_kg))
      ?? (fallback.latestWeightLog?.user_id === userId && fallback.latestWeightLog.date <= today
        && validWeight(fallback.latestWeightLog.weight_kg) ? fallback.latestWeightLog : null);
    setBodyFatLog(weightLogs.find((log) => log.date <= today && validBodyFat(log.body_fat_percent))
      ?? (latest && validBodyFat(latest.body_fat_percent) ? latest : null));
    setBodyStats(nextStats);
    setBodyWeightLog(latest);
    await cacheBodyStats(nextStats);
    if (latest) await refreshDailyActivity().catch(() => {});

    setLoading(false);
    setRefreshing(false);
  }

  const refreshAccountEmail = useCallback(async () => {
    if (!(await isOnline())) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.email || user.id !== session.user.id) return;
    const email = user.email;
    const previous = session.user.email ?? "";
    setUserDetails((current) => current?.id === user.id && current.email !== email ? { ...current, email } : current);
    if (previous !== email) {
      const { data, error } = await supabase.auth.refreshSession();
      if (!error && data.session?.user.id === user.id) await cacheConfirmedEmail(user.id, previous, email);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      const refreshEmail = () => void refreshAccountEmail().catch(() => {});
      const refreshProfile = () => void loadProfile().then(refreshEmail).catch((error) => {
        console.warn("Could not refresh profile:", error);
        setLoading(false);
        setRefreshing(false);
      });
      refreshProfile();
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") refreshProfile();
      });
      return () => subscription.remove();
    }, [refreshAccountEmail]),
  );

  async function onRefresh() {
    setRefreshing(true);
    await loadProfile();
    await refreshAccountEmail().catch(() => {});
  }

  function getInitialHeightForm(): HeightForm {
    return {
      height_cm: bodyStats?.height_cm ? String(bodyStats.height_cm) : "",
    };
  }

  async function updateHeight(form: HeightForm) {
    if (savingHeightRef.current) return;

    savingHeightRef.current = true;
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      savingHeightRef.current = false;
      showAlert("Error", "No authenticated user found.", true);
      return;
    }

    const heightCm = Number(form.height_cm);

    if (!validHeight(heightCm)) {
      savingHeightRef.current = false;
      showAlert("Required", "Please enter a valid height.");
      return;
    }

    try {
      setSavingHeight(true);

      const data = await saveFitnessBodyStats(supabase, user.id, { height: heightCm });
      const nextStats = { id: data.id, user_id: user.id, height_cm: data.height_cm };
      setBodyStats(nextStats);
      await cacheBodyStats(nextStats);
      void refreshDailyActivity().catch(() => {});
      setEditHeightVisible(false);
      showAlert("Updated", "Your height is saved for step distance estimates.");
    } catch (error) {
      console.log("Update height error:", error);
      showAlert("Error", "Something went wrong while updating height.", true);
    } finally {
      savingHeightRef.current = false;
      setSavingHeight(false);
    }
  }

  const alert = (
    <ThemedAlert
      visible={alertOpen}
      title={alertTitle}
      message={alertMessage}
      danger={alertDanger}
      onClose={() => setAlertOpen(false)}
      onConfirm={() => setAlertOpen(false)}
    />
  );

  if (loading) {
    return (
      <SafeAreaView
        edges={["top", "bottom"]}
        style={{ flex: 1, backgroundColor: theme.colors.background }}
      >
        <View
          style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
        >
          <ActivityIndicator color={theme.colors.primary} />
          <Text style={{ marginTop: 10, color: theme.colors.textMuted }}>
            Loading profile...
          </Text>
        </View>
        {alert}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={["top", "bottom"]}
      style={{ flex: 1, backgroundColor: theme.colors.background }}
    >
      {weightEditor && userDetails && (
        <LogBodyWeightModal userId={userDetails.id} initialLog={weightEditor.row} latestWeight={bodyWeightLog?.weight_kg}
          onClose={() => setWeightEditor(null)} onSaved={(log, edited) => {
            setBodyWeightLog((previous) => !previous || previous.id === log.id || Date.parse(previous.logged_at) <= Date.parse(log.logged_at) ? log : previous);
            setBodyFatLog((previous) => validBodyFat(log.body_fat_percent) &&
              (!previous || previous.id === log.id || Date.parse(previous.logged_at) <= Date.parse(log.logged_at)) ? log : previous);
            void loadProfile().catch(() => {});
            setWeightEditor(null);
            showAlert(log.offline ? "Saved Offline" : edited ? "Weight Updated" : "Logged",
              log.offline ? "Your weight will sync when you are online." : "Your weight log was saved.");
          }} />
      )}

      <EditHeightModal
        visible={editHeightVisible}
        saving={savingHeight}
        initialHeight={getInitialHeightForm()}
        onClose={() => setEditHeightVisible(false)}
        onSave={updateHeight}
      />

      <KeyboardFormScrollView
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: theme.layout.screenPadding,
          paddingBottom: 32,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.colors.primary}
          />
        }
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: 999,
              backgroundColor: theme.colors.surfaceAlt,
              borderWidth: 1,
              borderColor: theme.colors.border,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <UserRound size={28} color={theme.colors.primary} />
          </View>

          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontSize: 24,
                fontWeight: "900",
                color: theme.colors.text,
              }}
            >
              Profile
            </Text>
            <Text style={{ marginTop: 4, color: theme.colors.textMuted }}>
              {userDetails?.email || "Not signed in"}
            </Text>
          </View>
        </View>

        {userDetails && (
          <>
            <PersonalInformation key={userDetails.id} userId={userDetails.id} />
            <FitnessPhases userId={userDetails.id} />
          </>
        )}

        <Text
          style={{
            marginTop: 12,
            color: theme.colors.textMuted,
            lineHeight: 20,
            fontSize: 13,
          }}
        >
          Weight drives cardio calorie estimates. Height improves treadmill and
          indoor distance estimates from step count.
        </Text>

        <View style={cardStyle(theme, 18)}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <Text
              style={{
                color: theme.colors.text,
                fontSize: 16,
                fontWeight: "900",
              }}
            >
              Body Stats
            </Text>

            <Pressable
              onPress={() => router.push("/(tabs)/weight-reports" as any)}
              style={{
                width: 40,
                height: 40,
                borderRadius: theme.radius.pill,
                backgroundColor: theme.colors.surfaceAlt,
                borderWidth: 1,
                borderColor: theme.colors.border,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <BarChart3 size={18} color={theme.colors.text} />
            </Pressable>
          </View>

          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <StatBox
              theme={theme}
              icon={<Scale size={18} color={theme.colors.primary} />}
              label="Current Weight"
              value={formatNumber(bodyWeightLog?.weight_kg, " kg")}
              featured
              detail={formatLogDate(
                bodyWeightLog?.logged_at ||
                  bodyWeightLog?.created_at ||
                  bodyWeightLog?.date,
              )}
            />
            <StatBox
              theme={theme}
              icon={<Ruler size={18} color={theme.colors.primary} />}
              label="Height"
              value={formatNumber(validHeight(bodyStats?.height_cm) ? bodyStats.height_cm : null, " cm")}
              detail="Used for indoor distance"
            />
            <StatBox
              theme={theme}
              label="Body Fat"
              value={formatNumber(bodyFatLog?.body_fat_percent, "%")}
              detail={bodyFatLog?.date ?? "No log yet"}
            />
          </View>

          <Text style={{ color: theme.colors.text, fontWeight: "800", marginTop: 10 }}>BMI · {bmi === null ? "--" : `${bmi.toFixed(2)} kg/m²`}</Text>
          <Text style={{ color: theme.colors.textMuted }}>{BMI_NOTE}</Text>

          <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
            <ActionButton
              theme={theme}
              icon={<Scale size={17} color={theme.colors.textInverse} />}
              label={bodyWeightLog?.date === toLocalDateKey() ? "Update Weight" : "Log Weight"}
              primary
              onPress={() => setWeightEditor({ row: bodyWeightLog?.date === toLocalDateKey() ? bodyWeightLog : undefined })}
            />
            <ActionButton
              theme={theme}
              icon={<Ruler size={17} color={theme.colors.text} />}
              label="Edit Height"
              onPress={() => setEditHeightVisible(true)}
            />
          </View>
        </View>
        {userDetails && (
          <AccountSettings key={userDetails.id} email={userDetails.email} onEmailChanged={(email) => {
            setUserDetails((current) => current?.id === userDetails.id ? { ...current, email } : current);
            void cacheConfirmedEmail(userDetails.id, userDetails.email, email).catch(() => {});
          }} />
        )}
      </KeyboardFormScrollView>

      {alert}
    </SafeAreaView>
  );
}

function cardStyle(theme: AppTheme, marginTop: number) {
  return {
    marginTop,
    padding: 14,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    ...theme.shadow.card,
  };
}

function StatBox({
  theme,
  icon,
  label,
  value,
  detail,
  featured,
}: {
  theme: AppTheme;
  icon?: ReactNode;
  label: string;
  value: string;
  detail: string;
  featured?: boolean;
}) {
  return (
    <View
      style={{
        marginTop: 12,
        flexGrow: 1,
        flexBasis: featured ? "100%" : "47%",
        minWidth: featured ? "100%" : 132,
        padding: 12,
        borderRadius: theme.radius.lg,
        backgroundColor: theme.colors.surfaceAlt,
        borderWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      <View style={{ minHeight: 22 }}>{icon}</View>
      <Text style={{ marginTop: 8, color: theme.colors.textMuted, fontSize: 12 }}>
        {label}
      </Text>
      <Text
        style={{
          marginTop: 6,
          color: theme.colors.text,
          fontSize: featured ? 24 : 18,
          fontWeight: "900",
        }}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      <Text style={{ marginTop: 4, color: theme.colors.textFaint, fontSize: 11 }}>
        {detail}
      </Text>
    </View>
  );
}

function ActionButton({
  theme,
  icon,
  label,
  primary,
  onPress,
}: {
  theme: AppTheme;
  icon?: ReactNode;
  label: string;
  primary?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        flex: 1,
        minHeight: 46,
        borderRadius: theme.radius.md,
        backgroundColor: primary ? theme.colors.primaryFill : theme.colors.surfaceAlt,
        borderWidth: 1,
        borderColor: primary ? theme.colors.primary : theme.colors.border,
        justifyContent: "center",
        alignItems: "center",
        flexDirection: "row",
        gap: 6,
      }}
    >
      {icon}
      <Text
        style={{
          color: primary ? theme.colors.textInverse : theme.colors.text,
          fontWeight: "900",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
