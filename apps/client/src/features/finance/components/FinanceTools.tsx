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
      ["Transaction history", "/finance-history", ArrowLeftRight],
      ["Import statement", "/statement-import", FileInput],
      ["Accounts", "/finance-accounts", WalletCards],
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
