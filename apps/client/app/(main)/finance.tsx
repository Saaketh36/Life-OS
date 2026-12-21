import { PolarPanel } from "@/shared/components/PolarPanel";
import { offlineFinance } from "@/features/finance/offline/service";
import { PendingExpenses } from "@/features/finance/offline/FinanceSync";
import type { FinanceView } from "@/features/finance/offline/contract";
import { ActivityRow } from "@/features/finance/components/ActivityRow";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronUp from "lucide-react-native/icons/chevron-up";
import type { ComponentRef, ReactNode } from "react";
import { FinanceTools } from "@/features/finance/components/FinanceTools";
import { VoidTransaction } from "@/features/finance/components/VoidTransaction";
import { useAuthOwner } from "@/features/auth/AuthBoundary";
import { useCallback, useEffect, useState, useRef } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  Pressable,
  Alert,
  Platform,
} from "react-native";
import { useLocalSearchParams, useFocusEffect } from "expo-router";
import { AppText, Card, ActionButton } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";
import { formatPaise, parseRupeesToPaise } from "@/features/finance/domain/money";
import {
  createAccount,
  createCategory,
  loadFinance,
  saveBudget,
  saveTransaction,
  FinanceActionError,
  type Account,
  type Category,
} from "@/features/finance/data/financeRepository";
import { loadExpenseClassifierProfile } from "@/features/finance/data/expenseClassifierProfile";
import {
  canSaveExpenseCategory,
  confirmExpenseCategorySuggestion,
  selectExpenseCategoryManually,
  stageExpenseCategorySuggestion,
  suggestExpenseCategory,
} from "@/features/finance/domain/expenseClassification";
import type { FinanceSections } from "@/features/finance/data/financeContract";
import { getReportingPeriod } from "@/shared/utils/reportingPeriod";
import * as Crypto from "expo-crypto";
type Kind = "expense" | "income" | "transfer";
type TxInput = {
  kind: Kind;
  amount: string;
  accountId: string;
  destinationId?: string;
  categoryId?: string;
  note: string;
  occurredAt: string;
};
type Snapshot = FinanceSections;
type FinanceForm = { kind: "account" | "category" | "budget"; send: () => Promise<unknown> };
export default function Finance() {
  const owner = useAuthOwner();
  const saving = useRef(false);
  const params = useLocalSearchParams<{ action?: string; request?: string }>();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const requestedKind: Kind | undefined =
    params.action === "Add expense"
      ? "expense"
      : params.action === "Add income"
        ? "income"
        : params.action === "Transfer money"
          ? "transfer"
          : undefined;
  const lastQuickRequest = useRef<string | null>(null);
  const [data, setData] = useState<Snapshot | null>(null);
  const [cachedAt, setCachedAt] = useState<number>();
  const [storageError, setStorageError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<Kind>("expense");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [accountId, setAccountId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [operation, setOperation] = useState<{ id: string; input: TxInput } | null>(null);
  const [pendingForm, setPendingForm] = useState<FinanceForm | null>(null);
  const [newAccount, setNewAccount] = useState("");
  const [opening, setOpening] = useState("");
  const [accountKind, setAccountKind] = useState<Account["kind"]>("bank");
  const [newCategory, setNewCategory] = useState("");
  const [newCategoryKind, setNewCategoryKind] = useState<Category["kind"]>("expense");
  const [budgetLimit, setBudgetLimit] = useState("");
  const [budgetCategory, setBudgetCategory] = useState("");
  const [classifying, setClassifying] = useState(false);
  const [classificationMessage, setClassificationMessage] = useState("");
  const [categoryReview, setCategoryReview] = useState(() => stageExpenseCategorySuggestion(null));
  const requestSequence = useRef(0);
  const classifierSequence = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++requestSequence.current;
    setLoading(true);
    setError("");
    try {
      const view: FinanceView =
        offlineFinance && owner ? await offlineFinance.load(owner) : { data: await loadFinance() };
      const result = view.data;
      if (id !== requestSequence.current) return;
      setCachedAt(view.cachedAt);
      setStorageError(!!view.storageError);
      setData(result);
      setError(result.errors.join(" "));
      if (result.accounts) {
        setAccountId((current) =>
          result.accounts!.some((a) => a.id === current && !a.archived_at)
            ? current
            : (result.accounts!.find((a) => !a.archived_at)?.id ?? ""),
        );
        setDestinationId((current) =>
          result.accounts!.some((a) => a.id === current && !a.archived_at)
            ? current
            : (result.accounts!.find((a) => !a.archived_at)?.id ?? ""),
        );
      }
    } catch (e) {
      if (id === requestSequence.current)
        setError(e instanceof Error ? e.message : "Unable to load finance data.");
    } finally {
      if (id === requestSequence.current) setLoading(false);
    }
  }, [owner]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      const unsubscribe = owner
        ? offlineFinance?.subscribe(owner, (committed) => {
            if (committed) void refresh();
          })
        : undefined;
      return () => {
        unsubscribe?.();
        requestSequence.current += 1;
      };
    }, [refresh, owner]),
  );
  useEffect(() => {
    const sequence = ++classifierSequence.current;
    if (kind !== "expense" || !note.trim() || !data?.categories) {
      setClassifying(false);
      setClassificationMessage("");
      setCategoryReview(stageExpenseCategorySuggestion(null));
      return () => {
        if (classifierSequence.current === sequence) classifierSequence.current++;
      };
    }
    const timer = setTimeout(() => {
      setClassifying(true);
      void (async () => {
        try {
          const profile = await loadExpenseClassifierProfile(owner);
          const result = suggestExpenseCategory({
            description: note,
            categories: data.categories!.map((category) => ({
              id: category.id,
              name: category.name,
              kind: category.kind,
              archived: !!category.archived_at,
            })),
            ...profile,
          });
          if (classifierSequence.current !== sequence) return;
          setCategoryReview(stageExpenseCategorySuggestion(result.categoryId));
          if (result.categoryId)
            setClassificationMessage(
              `${result.categoryName} suggested. ${result.explanation} Confirm the suggestion or choose a category manually before saving.`,
            );
          else setClassificationMessage(result.explanation);
        } catch {
          if (classifierSequence.current === sequence) {
            setCategoryReview(stageExpenseCategorySuggestion(null));
            setClassificationMessage(
              "On-device classification settings are unavailable. Review the category manually.",
            );
          }
        } finally {
          if (classifierSequence.current === sequence) setClassifying(false);
        }
      })();
    }, 350);
    return () => {
      clearTimeout(timer);
      if (classifierSequence.current === sequence) classifierSequence.current++;
    };
  }, [note, kind, data?.categories, owner]);
  useEffect(() => {
    if (!requestedKind) {
      lastQuickRequest.current = null;
      return;
    }
    const request = requestedKind + ":" + (params.request ?? "");
    if (lastQuickRequest.current === request) return;
    lastQuickRequest.current = request;
    // A retry must retain the original operation and its displayed kind.
    if (!operation && !pendingForm && !saving.current) setKind(requestedKind);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [requestedKind, params.request, operation, pendingForm]);
  async function submit(queue = false) {
    if (saving.current || pendingForm) return;
    if (!operation && kind === "expense" && !canSaveExpenseCategory(categoryReview)) {
      setError("Confirm the suggested category or choose a category manually before saving.");
      return;
    }
    if (!operation) {
      if (!data?.accounts || (kind !== "transfer" && !data.categories)) {
        setError("Accounts or categories unavailable. Retry to load them.");
        return;
      }
      const activeAccount = (id: string) =>
        data.accounts?.some((account) => account.id === id && !account.archived_at);
      if (
        !activeAccount(accountId) ||
        (kind === "transfer" && (!activeAccount(destinationId) || destinationId === accountId))
      ) {
        setError(
          kind === "transfer" ? "Choose two different active accounts." : "Choose an active account.",
        );
        return;
      }
      if (
        kind !== "transfer" &&
        !data.categories?.some(
          (category) => category.id === categoryId && category.kind === kind && !category.archived_at,
        )
      ) {
        setError("Choose a category before saving.");
        return;
      }
    }
    try {
      parseRupeesToPaise(operation?.input.amount ?? amount);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check the amount.");
      return;
    }
    saving.current = true;
    const input = operation?.input ?? {
      kind,
      amount,
      accountId,
      destinationId,
      categoryId,
      note,
      occurredAt: new Date().toISOString(),
    };
    const request = operation ?? { id: Crypto.randomUUID(), input };
    setOperation(request);
    setBusy(true);
    setError("");
    try {
      if (queue) {
        const expense = request.input;
        if (!offlineFinance || !owner || expense.kind !== "expense" || !expense.categoryId) {
          throw new Error("Only expenses can be saved offline.");
        }
        await offlineFinance.save(owner, request.id, {
          kind: "expense",
          amount: expense.amount,
          note: expense.note,
          categoryId: expense.categoryId,
          accountId: expense.accountId,
          occurredAt: expense.occurredAt,
        });
      } else {
        await saveTransaction(request.id, request.input);
      }
      setOperation(null);
      setAmount("");
      setNote("");
      setCategoryId("");
      await refresh();
    } catch (e) {
      setError(
        queue
          ? "Device save could not be confirmed. Retry the same expense."
          : e instanceof Error
            ? e.message
            : "Transaction could not be confirmed.",
      );
      if (e instanceof FinanceActionError) setOperation(null);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function runForm(form: FinanceForm) {
    if (saving.current || operation) return;
    saving.current = true;
    setPendingForm(form);
    setBusy(true);
    setError("");
    try {
      await form.send();
      setPendingForm(null);
      if (form.kind === "account") {
        setNewAccount("");
        setOpening("");
      }
      if (form.kind === "category") {
        setNewCategory("");
        setKind(newCategoryKind);
      }
      if (form.kind === "budget") setBudgetLimit("");
      await refresh();
    } catch (error) {
      if (error instanceof FinanceActionError) setPendingForm(null);
      setError(
        error instanceof Error ? error.message : "Save could not be confirmed. Retry the same request.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function addAccount() {
    if (pendingForm) {
      if (pendingForm.kind === "account") void runForm(pendingForm);
      return;
    }
    const id = Crypto.randomUUID();
    const openedOn = new Date().toISOString().slice(0, 10);
    void runForm({
      kind: "account",
      send: () => createAccount(newAccount, accountKind, opening || "0", id, openedOn),
    });
  }

  function addCategory() {
    if (pendingForm) {
      if (pendingForm.kind === "category") void runForm(pendingForm);
      return;
    }
    if (!newCategory.trim()) return;
    const id = Crypto.randomUUID();
    void runForm({ kind: "category", send: () => createCategory(newCategory, newCategoryKind, id) });
  }

  function addBudget() {
    if (pendingForm) {
      if (pendingForm.kind === "budget") void runForm(pendingForm);
      return;
    }
    if (!data?.summary || !data.budgets) {
      setError("Budgets unavailable. Reload Finance before saving.");
      return;
    }
    const { start } = getReportingPeriod(data.summary.timezone);
    const categoryId = budgetCategory || null;
    const match = data.budgets.find((b) => b.period_start === start && b.category_id === categoryId);
    const id = Crypto.randomUUID();
    void runForm({
      kind: "budget",
      send: () =>
        saveBudget(
          {
            id: match?.id,
            revision: match?.revision,
            periodStart: start,
            categoryId,
            limit: budgetLimit,
          },
          id,
        ),
    });
  }

  const formsLocked = busy || !!operation || !!pendingForm;
  const formDisabled = (form: FinanceForm["kind"]) =>
    !!cachedAt || busy || !!operation || (!!pendingForm && pendingForm.kind !== form);
  useEffect(() => {
    if (operation || !data?.categories) return;
    const available = data.categories.filter(
      (c) => !c.archived_at && c.kind === (kind === "income" ? "income" : "expense"),
    );
    setCategoryId((current) => (available.some((c) => c.id === current) ? current : ""));
  }, [kind, data, operation]);
  useEffect(() => {
    if (operation || !data?.accounts) return;
    const available = data.accounts.filter((a) => !a.archived_at && a.id !== accountId);
    setDestinationId((current) =>
      available.some((a) => a.id === current) ? current : (available[0]?.id ?? ""),
    );
  }, [accountId, data, operation]);
  const accounts = data?.accounts?.filter((a) => !a.archived_at) ?? [];
  const categories =
    data?.categories?.filter(
      (c) => !c.archived_at && c.kind === (kind === "income" ? "income" : "expense"),
    ) ?? [];
  const transactionForm = (
    <FinanceFormSection title="Quick transaction" requiredOpen={!!operation || !!requestedKind}>
      <View style={s.rowWrap}>
        {(["expense", "income", "transfer"] as const).map((k) => (
          <Choice
            key={k}
            label={k}
            active={kind === k}
            disabled={formsLocked}
            onPress={() => setKind(k)}
          />
        ))}
      </View>
      <TextInput
        editable={!formsLocked}
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        accessibilityLabel="Amount in rupees"
        placeholder="Amount in ₹"
        placeholderTextColor={colors.secondaryText}
        style={s.amount}
      />
      <AppText style={s.muted}>From account</AppText>
      <SelectRows
        rows={accounts.map((a) => ({ id: a.id, label: a.name }))}
        selected={accountId}
        onSelect={setAccountId}
        disabled={formsLocked}
      />
      {kind === "transfer" ? (
        <>
          <AppText style={s.muted}>To account</AppText>
          <SelectRows
            rows={accounts.filter((a) => a.id !== accountId).map((a) => ({ id: a.id, label: a.name }))}
            selected={destinationId}
            onSelect={setDestinationId}
            disabled={formsLocked}
          />
        </>
      ) : (
        <>
          <AppText style={s.muted}>Category</AppText>
          <SelectRows
            rows={categories.map((c) => ({ id: c.id, label: c.name }))}
            selected={categoryId}
            onSelect={(value) => {
              classifierSequence.current++;
              setClassifying(false);
              setClassificationMessage("");
              const selection = selectExpenseCategoryManually(value);
              setCategoryId(selection.categoryId);
              setCategoryReview(selection.review);
            }}
            disabled={formsLocked}
          />
        </>
      )}
      <TextInput
        editable={!formsLocked}
        value={note}
        onChangeText={(value) => {
          classifierSequence.current++;
          setNote(value);
          setClassifying(false);
          setClassificationMessage("");
          setCategoryReview(stageExpenseCategorySuggestion(null));
        }}
        accessibilityLabel="Note optional"
        placeholder="Note (optional)"
        placeholderTextColor={colors.secondaryText}
        style={s.input}
      />
      {kind === "expense" && (
        <>
          {classifying ? <AppText style={s.muted}>Checking your local category rules…</AppText> : null}
          {classificationMessage ? <AppText accessibilityLiveRegion="polite" style={s.muted}>{classificationMessage}</AppText> : null}
          {categoryReview.requiresConfirmation && categoryReview.suggestedCategoryId ? (
            <ActionButton
              secondary
              disabled={formsLocked}
              label={
                "Confirm suggested category: " +
                (data?.categories?.find((c) => c.id === categoryReview.suggestedCategoryId)?.name ??
                  "category")
              }
              onPress={() => {
                const decision = confirmExpenseCategorySuggestion(categoryId, categoryReview);
                setCategoryId(decision.categoryId);
                setCategoryReview(decision.review);
                setClassificationMessage("Suggested category confirmed. You can save this expense.");
              }}
            />
          ) : null}
        </>
      )}
      <ActionButton
        disabled={
          busy ||
          !!pendingForm ||
          (!!cachedAt && (operation?.input.kind ?? kind) !== "expense") ||
          (!operation && kind === "expense" && categoryReview.requiresConfirmation)
        }
        label={
          busy
            ? "Saving…"
            : operation
              ? "Retry the same save"
              : kind === "expense" && categoryReview.requiresConfirmation
                ? "Confirm category before saving"
                : cachedAt
                  ? "Save expense on device"
                  : "Save " + kind
        }
        onPress={() => void submit(!!cachedAt)}
      />
      {!cachedAt &&
        owner &&
        offlineFinance &&
        !storageError &&
        (operation?.input.kind ?? kind) === "expense" && (
          <ActionButton
            secondary
            disabled={busy || !!pendingForm || (!operation && categoryReview.requiresConfirmation)}
            label="Save on device and sync"
            onPress={() => void submit(true)}
          />
        )}
      {operation ? (
        <AppText style={s.muted}>
          The result is unknown. Retry to safely confirm the same transaction.
        </AppText>
      ) : null}
    </FinanceFormSection>
  );
  return (
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
      <AppText accessibilityRole="header" style={s.title}>Finance</AppText>
      {cachedAt && (
        <Card>
          <AppText>Offline copy · {new Date(cachedAt).toLocaleString("en-IN")}</AppText>
          <AppText style={s.muted}>
            Only new expenses can be saved on this device. Other changes need a connection.
          </AppText>
          <ActionButton secondary label="Refresh Finance" onPress={() => void refresh()} />
        </Card>
      )}
      {storageError && (
        <AppText style={s.error}>Offline storage unavailable. Online saves are still available.</AppText>
      )}
      <PendingExpenses />
      {error ? (
        <Card>
          <AppText accessibilityRole="alert" style={s.error}>
            {error}
          </AppText>
          <ActionButton label="Try again" secondary onPress={() => void refresh()} />
        </Card>
      ) : null}
      {requestedKind && transactionForm}
      <PolarPanel waves>
        <AppText style={s.muted}>Total balance</AppText>
        {loading ? (
          <ActivityIndicator color={colors.accent} />
        ) : (
          <AppText style={s.balance}>
            {data?.summary ? formatPaise(BigInt(data.summary.balance_minor)) : "—"}
          </AppText>
        )}
        <AppText style={s.muted}>
          {cachedAt ? "Saved month" : "This month"}
        </AppText>
        {data?.summary ? (
          <View style={s.flow}>
            <View style={s.stat}>
              <AppText style={{color: colors.success}}>↙ Income</AppText>
              <AppText style={s.metric}>{formatPaise(BigInt(data.summary.income_minor))}</AppText>
            </View>
            <View style={s.stat}>
              <AppText style={{color: colors.softViolet}}>↗ Spent</AppText>
              <AppText style={s.metric}>{formatPaise(BigInt(data.summary.expense_minor))}</AppText>
            </View>
          </View>
        ) : !loading && <AppText>Totals unavailable. Try again.</AppText>}
      </PolarPanel>
      <View style={s.row}>
        <View style={s.stat}>
          <AppText style={s.muted}>Accounts</AppText>
          <AppText style={s.metric}>{data?.accounts ? accounts.length : "-"}</AppText>
        </View>
        <View style={s.stat}>
          <AppText style={s.muted}>Recent entries</AppText>
          <AppText style={s.metric}>
            {data?.transactions ? `Latest ${data.transactions.length}` : "—"}
          </AppText>
        </View>
      </View>
      <FinanceTools />
      <FinanceFormSection
        title="Add account"
        requiredOpen={pendingForm?.kind === "account" || data?.accounts?.length === 0}
      >
        <TextInput
          editable={!formsLocked}
          value={newAccount}
          onChangeText={setNewAccount}
          accessibilityLabel="Account name"
          placeholder="e.g. Everyday bank"
          placeholderTextColor={colors.secondaryText}
          style={s.input}
        />
        <View style={s.row}>
          {(["bank", "cash", "wallet"] as const).map((k) => (
            <Choice
              key={k}
              label={k}
              active={accountKind === k}
              disabled={formsLocked}
              onPress={() => setAccountKind(k)}
            />
          ))}
        </View>
        <TextInput
          editable={!formsLocked}
          value={opening}
          onChangeText={setOpening}
          keyboardType="decimal-pad"
          accessibilityLabel="Opening balance in rupees"
          placeholder="Opening balance (₹)"
          placeholderTextColor={colors.secondaryText}
          style={s.input}
        />
        <ActionButton
          disabled={formDisabled("account")}
          label={
            busy
              ? "Saving…"
              : pendingForm?.kind === "account"
                ? "Retry account creation"
                : "Create account"
          }
          onPress={addAccount}
        />
      </FinanceFormSection>
      {!requestedKind && transactionForm}
      <FinanceFormSection title="Manage categories" requiredOpen={pendingForm?.kind === "category"}>
        <View style={s.rowWrap}>
          <Choice
            label="Expense"
            active={newCategoryKind === "expense"}
            disabled={formsLocked}
            onPress={() => setNewCategoryKind("expense")}
          />
          <Choice
            label="Income"
            active={newCategoryKind === "income"}
            disabled={formsLocked}
            onPress={() => setNewCategoryKind("income")}
          />
        </View>
        <View style={s.row}>
          <TextInput
            editable={!formsLocked}
            value={newCategory}
            onChangeText={setNewCategory}
            accessibilityLabel="New category name"
            placeholder={newCategoryKind === "income" ? "New income category" : "New expense category"}
            placeholderTextColor={colors.secondaryText}
            style={[s.input, { flex: 1 }]}
          />
          <Pressable
            disabled={formDisabled("category") || !newCategory.trim()}
            accessibilityRole="button"
            accessibilityLabel="Add category"
            onPress={addCategory}
            style={[s.add, (formDisabled("category") || !newCategory.trim()) && { opacity: 0.5 }]}
          >
            <AppText>+</AppText>
          </Pressable>
        </View>
        <ActionButton
          disabled={formDisabled("category") || !newCategory.trim()}
          label={
            busy
              ? "Saving…"
              : pendingForm?.kind === "category"
                ? "Retry category creation"
                : "Add " + newCategoryKind + " category"
          }
          onPress={addCategory}
        />
      </FinanceFormSection>
      <FinanceFormSection title="Monthly budgets" requiredOpen={pendingForm?.kind === "budget"}>
        {data?.budgets?.map((b) => (
          <View key={b.id} style={s.transaction}>
            <AppText>
              {b.category_id
                ? (data.categories?.find((c) => c.id === b.category_id)?.name ?? "Category")
                : "Overall"}
            </AppText>
            <AppText>{formatPaise(BigInt(b.limit_minor))}</AppText>
          </View>
        ))}
        <TextInput
          editable={!formsLocked}
          value={budgetLimit}
          onChangeText={setBudgetLimit}
          keyboardType="decimal-pad"
          accessibilityLabel="Monthly budget amount in rupees"
          placeholder="Monthly limit in ₹"
          placeholderTextColor={colors.secondaryText}
          style={s.input}
        />
        <View style={s.rowWrap}>
          <Choice
            label="Overall budget"
            active={!budgetCategory}
            disabled={formsLocked}
            onPress={() => setBudgetCategory("")}
          />
          {data?.categories
            ?.filter((c) => c.kind === "expense" && !c.archived_at)
            .map((c) => (
              <Choice
                key={c.id}
                label={c.name}
                active={budgetCategory === c.id}
                disabled={formsLocked}
                onPress={() => setBudgetCategory(c.id)}
              />
            ))}
        </View>
        <ActionButton
          disabled={formDisabled("budget")}
          label={
            busy
              ? "Saving…"
              : pendingForm?.kind === "budget"
                ? "Retry budget save"
                : "Set monthly budget"
          }
          onPress={addBudget}
        />
      </FinanceFormSection>
      <Card>
        <AppText style={s.section}>Recent activity</AppText>
        {loading ? (
          <ActivityIndicator color={colors.accent} />
        ) : data?.transactions?.length ? (
          data.transactions.map((transaction) => (
            <ActivityRow
              key={transaction.id}
              transaction={transaction}
              timezone={data.summary?.timezone}
            />
          ))
        ) : (
          <AppText style={s.muted}>
            {data?.transactions ? "No transactions yet." : "Activity unavailable. Try again."}
          </AppText>
        )}
      </Card>
      {!cachedAt && data?.transactions && (
        <VoidTransaction transactions={data.transactions!} onSaved={refresh} />
      )}
    </ScrollView>
  );
}
function FinanceFormSection({
  title,
  requiredOpen,
  children,
}: {
  title: string;
  requiredOpen: boolean;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const open = expanded || requiredOpen;
  return (
    <Card>
      {requiredOpen ? (
        <AppText accessibilityRole="header" style={s.section}>
          {title}
        </AppText>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setExpanded((value) => !value)}
          style={s.formHeader}
        >
          <AppText style={s.section}>{title}</AppText>
          {open ? (
            <ChevronUp size={20} color={colors.softViolet} />
          ) : (
            <ChevronDown size={20} color={colors.softViolet} />
          )}
        </Pressable>
      )}
      {open && children}
    </Card>
  );
}

function Choice({
  label,
  active,
  onPress,
  disabled = false,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
      onPress={onPress}
      style={[s.choice, active && s.active, disabled && { opacity: 0.65 }]}
    >
      <AppText style={active ? s.activeText : s.muted}>{label}</AppText>
    </Pressable>
  );
}
function SelectRows({
  rows,
  selected,
  onSelect,
  disabled = false,
}: {
  rows: { id: string; label: string }[];
  selected: string;
  onSelect: (id: string) => void;
  disabled?: boolean;
}) {
  return (
    <View style={s.rowWrap}>
      {rows.map((r) => (
        <Choice
          key={r.id}
          label={r.label}
          active={selected === r.id}
          onPress={() => onSelect(r.id)}
          disabled={disabled}
        />
      ))}
    </View>
  );
}
const s = StyleSheet.create({
  formHeader: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  page: { maxWidth: 980, width: "100%", alignSelf: "center", padding: 20, gap: 16, paddingBottom: 40 },
  title: { fontSize: 27, lineHeight: 35, fontWeight: "700", color: colors.text },
  muted: { color: colors.secondaryText },
  balance: { fontSize: 31, lineHeight: 40, fontWeight: "700", color: colors.text },
  row: { flexDirection: "row", gap: 8, alignItems: "center" },
  rowWrap: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  flow: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  stat: { flexBasis: 110, flexGrow: 1, minWidth: 0, gap: 3 },
  metric: { fontSize: 18, lineHeight: 25, fontWeight: "600", color: colors.text },
  section: { fontWeight: "700", fontSize: 17 },
  input: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 12,
    marginVertical: 6,
    flexGrow: 1,
  },
  amount: {
    height: 64,
    fontSize: 34,
    textAlign: "center",
    color: colors.text,
    borderBottomWidth: 1,
    borderColor: colors.border,
    marginBottom: 12,
  },
  choice: {
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.elevated,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 24,
    justifyContent: "center",
  },
  active: { borderColor: colors.accent, backgroundColor: "#113952" },
  activeText: { color: colors.softViolet },
  add: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  transaction: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderColor: colors.border,
  },

  error: { color: colors.error },
});
