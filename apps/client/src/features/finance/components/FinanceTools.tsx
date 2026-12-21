import type { PropsWithChildren } from "react";
import { Link } from "expo-router";
import ArrowLeftRight from "lucide-react-native/icons/arrow-left-right";
import ChartNoAxesCombined from "lucide-react-native/icons/chart-no-axes-combined";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import FileInput from "lucide-react-native/icons/file-input";
import FolderTree from "lucide-react-native/icons/folder-tree";
import PiggyBank from "lucide-react-native/icons/piggy-bank";
import Repeat2 from "lucide-react-native/icons/repeat-2";
import Tags from "lucide-react-native/icons/tags";
import Target from "lucide-react-native/icons/target";
import TrendingUp from "lucide-react-native/icons/trending-up";
import WalletCards from "lucide-react-native/icons/wallet-cards";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "@/shared/components/Primitives";
import { colors, radius, space } from "@/shared/theme/tokens";

const groups = [
  {
    title: "Manage",
    items: [
      ["Import statement", "/statement-import", FileInput],
      ["Categories", "/finance-categories", FolderTree],
      ["Expense classification", "/finance-classification", Tags],
    ],
  },
  {
    title: "Plan and review",
    items: [
      ["Budgets and insights", "/finance-analytics", Target],
      ["Recurring transactions", "/finance-recurring", Repeat2],
      ["Savings goals", "/finance-goals", PiggyBank],
      ["Financial reports", "/finance-reports", ChartNoAxesCombined],
      ["Seven-day forecast", "/finance-forecast", TrendingUp],
    ],
  },
] as const;

export function FinanceDeck({ children, accounts, entries }: PropsWithChildren<{
  accounts?: number;
  entries?: number;
}>) {
  const shortcuts = [
    ["Accounts", "/finance-accounts", WalletCards, accounts],
    ["Transaction history", "/finance-history", ArrowLeftRight, entries == null ? null : `Latest ${entries}`],
  ] as const;
  return (
    <View>
      <View style={{zIndex: 3}}>{children}</View>
      {shortcuts.map(([label, href, Icon, value], index) => (
        <View key={href} style={[styles.layer, index === 0 ? styles.first : styles.last]}>
          <Link href={href} asChild>
            <Pressable>
              {({ pressed }) => (
                <View style={[styles.row, pressed && styles.pressed]}>
                  <Icon color={colors.softViolet} size={20} />
                  <AppText style={styles.label}>{label}</AppText>
                  {value != null && <AppText style={styles.amount}>{value}</AppText>}
                  <ChevronRight size={18} color={colors.softViolet} />
                </View>
              )}
            </Pressable>
          </Link>
        </View>
      ))}
    </View>
  );
}

export function FinanceTools() {
  return (
    <View style={styles.groups}>
      {groups.map((group) => (
        <View key={group.title} style={styles.group}>
          <AppText accessibilityRole="header" style={styles.heading}>
            {group.title}
          </AppText>
          <View style={styles.list}>
            {group.items.map(([label, href, Icon], index) => (
              <Link key={href} href={href} asChild>
                <Pressable>
                  {({ pressed }) => (
                    <View style={[styles.row, index > 0 && styles.divider, pressed && styles.pressed]}>
                      <View style={styles.icon}><Icon size={18} color={colors.softViolet} /></View>
                      <AppText style={styles.label}>{label}</AppText>
                      <ChevronRight size={17} color={colors.secondaryText} />
                    </View>
                  )}
                </Pressable>
              </Link>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {marginTop: -22, paddingTop: 22, borderRadius: 20, borderWidth: 1, overflow: "hidden"},
  first: {marginHorizontal: 7, zIndex: 2, backgroundColor: "#153D57", borderColor: "#316889"},
  last: {marginHorizontal: 14, zIndex: 1, backgroundColor: "#102941", borderColor: "#29516B"},
  amount: {color: colors.softViolet, maxWidth: "32%", fontVariant: ["tabular-nums"]},
  groups: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  group: { flexGrow: 1, flexBasis: 300, minWidth: 0, gap: space.xs },
  heading: { fontSize: 17, fontWeight: "600" },
  list: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    overflow: "hidden",
    borderColor: colors.border,
    borderWidth: 1,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    minHeight: 52,
  },
  icon: { backgroundColor: "#11334A", borderRadius: 11, width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  label: { flex: 1, fontWeight: "500" },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  pressed: { backgroundColor: colors.elevated },
});
