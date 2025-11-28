import React, { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import AppLayout from "@/components/layout/app-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import { Label } from "@/components/ui/label";
import { DataTable } from "@/components/ui/data-table";
import {
  Search,
  Save,
  RefreshCw,
  TrendingUp,
  Users,
  Store,
  Landmark,
  Wallet,
  Edit2,
  Check,
  X,
  AlertCircle,
} from "lucide-react";
import { authenticatedApiRequest } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import { useTenantSlug } from "@/contexts/tenant-slug-context";
import { PERMISSIONS } from "@/lib/permissions";
import { PermissionGuard } from "@/components/ui/permission-guard";
import type {
  PaginationOptions,
  PaginatedResult,
  Vendor,
  Retailer,
  BankAccount,
} from "../../shared/schema";

// Helper function to format date to YYYY-MM-DD in local timezone
const formatDateForInput = (date: Date | null | undefined): string => {
  if (!date) return "";
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// EditData interface for tracking inline edits
interface EditData {
  openingBalance?: string;
  openingCrateBalance?: string;
  openingUdhaaarBalance?: string;
  openingDate?: string;
  notes?: string;
  isDirty: boolean;
}

// Validation error interface
interface ValidationErrors {
  openingBalance?: string;
  openingCrateBalance?: string;
  openingUdhaaarBalance?: string;
  openingDate?: string;
}

// Batch progress tracking
interface BatchProgress {
  current: number;
  total: number;
  failed: number;
}

// Original values for rollback
interface OriginalValues {
  [entityId: string]: {
    openingBalance?: string;
    openingCrateBalance?: string;
    openingUdhaaarBalance?: string;
    openingDate?: string;
    notes?: string;
  };
}

// Editable Cell Component
interface EditableCellProps {
  value: string | number | null;
  entityId: string;
  field: keyof EditData;
  type?: "number" | "date" | "text" | "integer";
  isEditing: boolean;
  onEdit: () => void;
  onSave: () => void;
  onCancel: () => void;
  onChange: (value: string) => void;
  isSaving?: boolean;
  validationError?: string;
}

const EditableCell: React.FC<EditableCellProps> = ({
  value,
  entityId,
  field,
  type = "number",
  isEditing,
  onEdit,
  onSave,
  onCancel,
  onChange,
  isSaving = false,
  validationError,
}) => {
  const displayValue =
    value !== null && value !== undefined
      ? type === "date"
        ? value.toString() // Date inputs expect YYYY-MM-DD format
        : type === "integer"
        ? value.toString() // Plain integer without currency
        : type === "number"
        ? `₹${parseFloat(value.toString()).toLocaleString("en-IN")}`
        : value
      : type === "date"
      ? ""
      : type === "integer"
      ? "0"
      : "₹0.00";

  if (!isEditing) {
    return (
      <div className="flex items-center justify-between group">
        <span className="font-medium">{displayValue}</span>
        <Button
          variant="ghost"
          size="sm"
          className="opacity-60 group-hover:opacity-100 transition-opacity h-6 w-6 p-0"
          onClick={onEdit}
        >
          <Edit2 className="h-3 w-3" />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Input
          type={type === "date" ? "date" : type === "integer" ? "number" : type === "number" ? "number" : "text"}
          step={type === "number" ? "0.01" : type === "integer" ? "1" : undefined}
          value={value?.toString() || ""}
          onChange={(e) => onChange(e.target.value)}
          className={`h-8 w-32 ${validationError ? "border-red-500" : ""}`}
          autoFocus
        />
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-6 w-6 p-0 text-green-600 hover:text-green-700"
            onClick={onSave}
            disabled={isSaving || !!validationError}
          >
            <Check className="h-3 w-3" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 w-6 p-0 text-red-600 hover:text-red-700"
            onClick={onCancel}
            disabled={isSaving}
          >
            <X className="h-3 w-3" />
          </Button>
        </div>
      </div>
      {validationError && (
        <span className="text-xs text-red-500">{validationError}</span>
      )}
    </div>
  );
};

export default function OpeningBalances() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { slug } = useTenantSlug();
  const [, setLocation] = useLocation();

  // Tab state
  const [activeTab, setActiveTab] = useState<"vendors" | "retailers" | "bank-accounts" | "cash">("vendors");

  // Editing state
  const [editingRows, setEditingRows] = useState<Map<string, EditData>>(new Map());
  const [selectedRows, setSelectedRows] = useState<Set<string>>(new Set());
  const [savingRows, setSavingRows] = useState<Set<string>>(new Set());
  const [validationErrors, setValidationErrors] = useState<Map<string, ValidationErrors>>(new Map());
  const [originalValues, setOriginalValues] = useState<OriginalValues>({});
  const [successfulUpdates, setSuccessfulUpdates] = useState<Set<string>>(new Set());

  // Batch update state
  const [isBatchUpdating, setIsBatchUpdating] = useState(false);
  const [batchProgress, setBatchProgress] = useState<BatchProgress>({
    current: 0,
    total: 0,
    failed: 0,
  });

  // Cash opening balance state
  const [cashOpeningBalanceData, setCashOpeningBalanceData] = useState<{
    openingBalance?: string;
    openingDate?: string;
    notes?: string;
    isDirty: boolean;
  }>({
    isDirty: false,
  });
  const [isSavingCash, setIsSavingCash] = useState(false);

  // Pagination options for each tab
  const [vendorsPaginationOptions, setVendorsPaginationOptions] = useState<PaginationOptions>({
    page: 1,
    limit: 20,
    search: "",
    sortBy: "name",
    sortOrder: "asc",
    status: undefined,
  });

  const [retailersPaginationOptions, setRetailersPaginationOptions] = useState<PaginationOptions>({
    page: 1,
    limit: 20,
    search: "",
    sortBy: "name",
    sortOrder: "asc",
    status: undefined,
  });

  const [bankAccountsPaginationOptions, setBankAccountsPaginationOptions] = useState<PaginationOptions>({
    page: 1,
    limit: 20,
    search: "",
    sortBy: "name",
    sortOrder: "asc",
    status: undefined,
  });

  // Search input states
  const [vendorsSearchInput, setVendorsSearchInput] = useState("");
  const [retailersSearchInput, setRetailersSearchInput] = useState("");
  const [bankAccountsSearchInput, setBankAccountsSearchInput] = useState("");
  const [cashSearchInput, setCashSearchInput] = useState("");

  // Data fetching queries
  const vendorsQuery = useQuery({
    queryKey: ["/api/vendors", vendorsPaginationOptions],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (vendorsPaginationOptions.page) params.append("page", vendorsPaginationOptions.page.toString());
      if (vendorsPaginationOptions.limit) params.append("limit", vendorsPaginationOptions.limit.toString());
      if (vendorsPaginationOptions.search) params.append("search", vendorsPaginationOptions.search);
      if (vendorsPaginationOptions.sortBy) params.append("sortBy", vendorsPaginationOptions.sortBy);
      if (vendorsPaginationOptions.sortOrder) params.append("sortOrder", vendorsPaginationOptions.sortOrder);
      if (vendorsPaginationOptions.status) params.append("status", vendorsPaginationOptions.status);

      const response = await authenticatedApiRequest("GET", `/api/vendors?${params.toString()}`);
      return response.json() as Promise<PaginatedResult<Vendor>>;
    },
    enabled: activeTab === "vendors",
  });

  const retailersQuery = useQuery({
    queryKey: ["/api/retailers", retailersPaginationOptions],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (retailersPaginationOptions.page) params.append("page", retailersPaginationOptions.page.toString());
      if (retailersPaginationOptions.limit) params.append("limit", retailersPaginationOptions.limit.toString());
      if (retailersPaginationOptions.search) params.append("search", retailersPaginationOptions.search);
      if (retailersPaginationOptions.sortBy) params.append("sortBy", retailersPaginationOptions.sortBy);
      if (retailersPaginationOptions.sortOrder) params.append("sortOrder", retailersPaginationOptions.sortOrder);
      if (retailersPaginationOptions.status) params.append("status", retailersPaginationOptions.status);

      const response = await authenticatedApiRequest("GET", `/api/retailers?${params.toString()}`);
      return response.json() as Promise<PaginatedResult<Retailer>>;
    },
    enabled: activeTab === "retailers",
  });

  const bankAccountsQuery = useQuery({
    queryKey: ["/api/bank-accounts", bankAccountsPaginationOptions],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (bankAccountsPaginationOptions.page) params.append("page", bankAccountsPaginationOptions.page.toString());
      if (bankAccountsPaginationOptions.limit) params.append("limit", bankAccountsPaginationOptions.limit.toString());
      if (bankAccountsPaginationOptions.search) params.append("search", bankAccountsPaginationOptions.search);
      if (bankAccountsPaginationOptions.sortBy) params.append("sortBy", bankAccountsPaginationOptions.sortBy);
      if (bankAccountsPaginationOptions.sortOrder) params.append("sortOrder", bankAccountsPaginationOptions.sortOrder);
      if (bankAccountsPaginationOptions.status) params.append("status", bankAccountsPaginationOptions.status);

      const response = await authenticatedApiRequest("GET", `/api/bank-accounts?${params.toString()}`);
      return response.json() as Promise<PaginatedResult<BankAccount>>;
    },
    enabled: activeTab === "bank-accounts",
  });

  // Cash balance queries
  const cashKpiQuery = useQuery({
    queryKey: ["/api/ledgers/kpi"],
    queryFn: async () => {
      const response = await authenticatedApiRequest("GET", "/api/ledgers/kpi");
      return response.json() as Promise<{ cashBalance: number; totalBankBalance: number }>;
    },
    enabled: activeTab === "cash",
  });

  const cashbookStatusQuery = useQuery({
    queryKey: ["/api/ledgers/cashbook/status"],
    queryFn: async () => {
      const response = await authenticatedApiRequest("GET", "/api/ledgers/cashbook/status");
      return response.json() as Promise<{ hasEntries: boolean; currentBalance: string }>;
    },
    enabled: activeTab === "cash",
  });

  // Summary statistics calculation
  const vendorsSummary = useMemo(() => {
    if (!vendorsQuery.data) return { total: 0, totalOpeningBalance: 0, activeCount: 0 };

    const data = vendorsQuery.data.data;
    const totalOpeningBalance = data.reduce((sum, vendor) => {
      const balance = (vendor as any).openingBalance || vendor.balance || "0";
      return sum + parseFloat(balance);
    }, 0);

    const activeCount = data.filter((v) => v.isActive).length;

    return {
      total: vendorsQuery.data.pagination.total,
      totalOpeningBalance,
      activeCount,
    };
  }, [vendorsQuery.data]);

  const retailersSummary = useMemo(() => {
    if (!retailersQuery.data) return { total: 0, totalOpeningBalance: 0, activeCount: 0 };

    const data = retailersQuery.data.data;
    const totalOpeningBalance = data.reduce((sum, retailer) => {
      const balance = (retailer as any).openingUdhaaarBalance || retailer.udhaaarBalance || "0";
      return sum + parseFloat(balance);
    }, 0);

    const activeCount = data.filter((r) => r.isActive).length;

    return {
      total: retailersQuery.data.pagination.total,
      totalOpeningBalance,
      activeCount,
    };
  }, [retailersQuery.data]);

  const bankAccountsSummary = useMemo(() => {
    if (!bankAccountsQuery.data) return { total: 0, totalOpeningBalance: 0, activeCount: 0 };

    const data = bankAccountsQuery.data.data;
    const totalOpeningBalance = data.reduce((sum, account) => {
      const balance = (account as any).openingBalance || account.balance || "0";
      return sum + parseFloat(balance);
    }, 0);

    const activeCount = data.filter((a) => a.isActive).length;

    return {
      total: bankAccountsQuery.data.pagination.total,
      totalOpeningBalance,
      activeCount,
    };
  }, [bankAccountsQuery.data]);

  const cashSummaryStats = useMemo(() => {
    const cashBalance = cashKpiQuery.data?.cashBalance || 0;
    const hasOpeningBalance = cashbookStatusQuery.data?.hasEntries || false;
    
    return {
      totalCashBalance: cashBalance,
      hasOpeningBalance,
    };
  }, [cashKpiQuery.data, cashbookStatusQuery.data]);

  // Validation function
  const validateField = (field: keyof EditData, value: string): string | undefined => {
    if (!value || value.trim() === "") return undefined;

    if (field === "openingBalance" || field === "openingUdhaaarBalance") {
      const num = parseFloat(value);
      if (isNaN(num)) return "Must be a valid number";
      return undefined;
    }

    if (field === "openingCrateBalance") {
      const num = parseInt(value, 10);
      if (isNaN(num)) return "Must be a valid integer";
      if (num < 0) return "Cannot be negative";
      if (!Number.isInteger(parseFloat(value))) return "Must be a whole number";
      return undefined;
    }

    if (field === "openingDate") {
      const date = new Date(value);
      if (isNaN(date.getTime())) return "Must be a valid date";
      return undefined;
    }

    return undefined;
  };

  // Inline editing handlers
  const handleEditCell = (entityId: string, field: keyof EditData, currentValue: string | number | null) => {
    setEditingRows((prev) => {
      const newMap = new Map(prev);
      const existing = newMap.get(entityId) || { isDirty: false };
      newMap.set(entityId, {
        ...existing,
        [field]: currentValue?.toString() || "",
        isDirty: true,
      });
      return newMap;
    });
  };

  const handleCancelEdit = (entityId: string) => {
    setEditingRows((prev) => {
      const newMap = new Map(prev);
      newMap.delete(entityId);
      return newMap;
    });
    setValidationErrors((prev) => {
      const newMap = new Map(prev);
      newMap.delete(entityId);
      return newMap;
    });
  };

  const handleCellChange = (entityId: string, field: keyof EditData, value: string) => {
    setEditingRows((prev) => {
      const newMap = new Map(prev);
      const existing = newMap.get(entityId) || { isDirty: false };
      newMap.set(entityId, {
        ...existing,
        [field]: value,
        isDirty: true,
      });
      return newMap;
    });

    // Validate the field
    const error = validateField(field, value);
    setValidationErrors((prev) => {
      const newMap = new Map(prev);
      const existing = newMap.get(entityId) || {};
      if (error) {
        newMap.set(entityId, { ...existing, [field]: error });
      } else {
        // Filter to keep only ValidationErrors fields (exclude isDirty, notes, etc.)
        const validationFields = ['openingBalance', 'openingCrateBalance', 'openingUdhaaarBalance', 'openingDate'];
        const filteredErrors = Object.fromEntries(
          Object.entries(existing).filter(([k]) => validationFields.includes(k) && k !== field)
        ) as ValidationErrors;
        
        if (Object.keys(filteredErrors).length > 0) {
          newMap.set(entityId, filteredErrors);
        } else {
          newMap.delete(entityId);
        }
      }
      return newMap;
    });
  };

  // Individual save functionality
  const handleSaveRow = async (entityId: string, entityType: "vendors" | "retailers" | "bank-accounts") => {
    const editData = editingRows.get(entityId);
    if (!editData || !editData.isDirty) return;

    setSavingRows((prev) => new Set(prev).add(entityId));

    try {
      // Clean payload: remove undefined, null, and empty string values
      const cleanedPayload = Object.entries(editData).reduce((acc, [key, value]) => {
        if (key !== "isDirty" && value !== undefined && value !== null && value !== "") {
          (acc as any)[key] = value;
        }
        return acc;
      }, {} as Record<string, any>);

      const endpoint = `/api/${entityType}/${entityId}/opening-balance`;
      const response = await authenticatedApiRequest("PUT", endpoint, cleanedPayload);

      if (!response.ok) {
        throw new Error("Failed to update opening balance");
      }

      toast({
        title: "Success",
        description: "Opening balance updated successfully",
      });

      // Invalidate queries
      queryClient.invalidateQueries({ queryKey: [`/api/${entityType}`] });
      queryClient.invalidateQueries({ queryKey: [`/api/${entityType}`, entityId] });

      // Remove from editing state
      handleCancelEdit(entityId);
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to update opening balance",
        variant: "destructive",
      });
    } finally {
      setSavingRows((prev) => {
        const newSet = new Set(prev);
        newSet.delete(entityId);
        return newSet;
      });
    }
  };

  // Save cash opening balance
  const handleSaveCashOpeningBalance = async () => {
    if (!cashOpeningBalanceData.isDirty) return;
    
    setIsSavingCash(true);
    
    try {
      // Clean payload: remove undefined, null, empty string, and isDirty
      const cleanedPayload = Object.entries(cashOpeningBalanceData).reduce((acc, [key, value]) => {
        if (key !== "isDirty" && value !== undefined && value !== null && value !== "") {
          (acc as any)[key] = value;
        }
        return acc;
      }, {} as Record<string, any>);

      const response = await authenticatedApiRequest("PUT", "/api/cash/opening-balance", cleanedPayload);

      if (!response.ok) {
        throw new Error("Failed to update cash opening balance");
      }

      toast({
        title: "Success",
        description: "Cash opening balance updated successfully",
      });

      // Invalidate queries
      queryClient.invalidateQueries({ queryKey: ["/api/cashbook"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers/kpi"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers/cashbook/status"] });

      // Reset dirty state
      setCashOpeningBalanceData((prev) => ({ ...prev, isDirty: false }));
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to update cash opening balance",
        variant: "destructive",
      });
    } finally {
      setIsSavingCash(false);
    }
  };

  // Batch update functionality
  const handleBatchUpdate = async () => {
    if (selectedRows.size === 0) {
      toast({
        title: "No rows selected",
        description: "Please select at least one row to update",
        variant: "destructive",
      });
      return;
    }

    const rowsToUpdate = Array.from(selectedRows).filter((id) => {
      const editData = editingRows.get(id);
      return editData && editData.isDirty;
    });

    if (rowsToUpdate.length === 0) {
      toast({
        title: "No changes to update",
        description: "Please make changes to the selected rows before updating",
        variant: "destructive",
      });
      return;
    }

    // Capture original values before batch update
    const currentData = activeTab === "vendors" 
      ? vendorsQuery.data?.data 
      : activeTab === "retailers" 
        ? retailersQuery.data?.data 
        : bankAccountsQuery.data?.data;

    const originalValuesBackup: OriginalValues = {};
    rowsToUpdate.forEach((entityId) => {
      const entity = currentData?.find((item: any) => item.id === entityId);
      if (entity) {
        originalValuesBackup[entityId] = {
          openingBalance: (entity as any).openingBalance || (entity as any).balance,
          openingCrateBalance: (entity as any).openingCrateBalance !== undefined ? (entity as any).openingCrateBalance : (entity as any).crateBalance,
          openingUdhaaarBalance: (entity as any).openingUdhaaarBalance || (entity as any).udhaaarBalance,
          openingDate: (entity as any).openingDate,
          notes: (entity as any).notes,
        };
      }
    });

    setOriginalValues(originalValuesBackup);
    setIsBatchUpdating(true);
    setBatchProgress({ current: 0, total: rowsToUpdate.length, failed: 0 });

    const failedUpdates: Array<{ id: string; error: string }> = [];
    const successfulIds = new Set<string>();

    for (let i = 0; i < rowsToUpdate.length; i++) {
      const entityId = rowsToUpdate[i];
      const editData = editingRows.get(entityId);

      if (!editData) continue;

      try {
        // Clean payload
        const cleanedPayload = Object.entries(editData).reduce((acc, [key, value]) => {
          if (key !== "isDirty" && value !== undefined && value !== null && value !== "") {
            acc[key as keyof EditData] = value;
          }
          return acc;
        }, {} as Partial<EditData>);

        const endpoint = `/api/${activeTab}/${entityId}/opening-balance`;
        const response = await authenticatedApiRequest("PUT", endpoint, cleanedPayload);

        if (!response.ok) {
          throw new Error("Failed to update");
        }

        successfulIds.add(entityId);
        setBatchProgress((prev) => ({ ...prev, current: i + 1 }));
      } catch (error: any) {
        failedUpdates.push({ id: entityId, error: error.message });
        setBatchProgress((prev) => ({ ...prev, current: i + 1, failed: prev.failed + 1 }));
        
        // Stop on first failure to avoid partial state
        break;
      }
    }

    // Invalidate queries
    queryClient.invalidateQueries({ queryKey: [`/api/${activeTab}`] });

    // Show summary toast with rollback option
    const successCount = successfulIds.size;
    setSuccessfulUpdates(successfulIds);
    
    if (failedUpdates.length > 0) {
      toast({
        title: "Batch Update Failed",
        description: `${successCount} succeeded, stopped at first failure. You can revert successful updates if needed.`,
        variant: "destructive",
      });
    } else {
      toast({
        title: "Batch Update Complete",
        description: `${successCount} updates completed successfully`,
      });
      // Clear editing state on full success
      setEditingRows(new Map());
      setSelectedRows(new Set());
      setOriginalValues({});
      setSuccessfulUpdates(new Set());
    }

    setIsBatchUpdating(false);
  };

  // Rollback batch updates
  const handleRollbackBatchUpdate = async () => {
    if (successfulUpdates.size === 0) return;

    setIsBatchUpdating(true);
    setBatchProgress({ current: 0, total: successfulUpdates.size, failed: 0 });

    const idsToRollback = Array.from(successfulUpdates);
    
    for (let i = 0; i < idsToRollback.length; i++) {
      const entityId = idsToRollback[i];
      const originalData = originalValues[entityId];

      if (!originalData) continue;

      try {
        // Build cleaned payload using type assertion to avoid type inference issues
        const cleanedPayload: Partial<EditData> = {};
        Object.entries(originalData).forEach(([key, value]) => {
          if (value !== undefined && value !== null && value !== "") {
            (cleanedPayload as any)[key] = value;
          }
        });

        const endpoint = `/api/${activeTab}/${entityId}/opening-balance`;
        await authenticatedApiRequest("PUT", endpoint, cleanedPayload);

        setBatchProgress((prev) => ({ ...prev, current: i + 1 }));
      } catch (error: any) {
        setBatchProgress((prev) => ({ ...prev, current: i + 1, failed: prev.failed + 1 }));
      }
    }

    // Invalidate queries
    queryClient.invalidateQueries({ queryKey: [`/api/${activeTab}`] });

    toast({
      title: "Rollback Complete",
      description: `Reverted ${idsToRollback.length} updates`,
    });

    // Clear states
    setEditingRows(new Map());
    setSelectedRows(new Set());
    setOriginalValues({});
    setSuccessfulUpdates(new Set());
    setIsBatchUpdating(false);
  };

  // Table columns configuration
  const vendorsColumns = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Vendor Name",
        cell: (value: string) => <span className="font-medium">{value}</span>,
      },
      {
        accessorKey: "balance",
        header: "Opening Balance",
        cell: (value: string | null, row: Vendor) => {
          const isEditing = editingRows.has(row.id) && editingRows.get(row.id)?.openingBalance !== undefined;
          const editValue = editingRows.get(row.id)?.openingBalance;
          const displayValue = (row as any).openingBalance || value;
          const validationError = validationErrors.get(row.id)?.openingBalance;

          return (
            <EditableCell
              value={isEditing ? editValue || "" : displayValue}
              entityId={row.id}
              field="openingBalance"
              type="number"
              isEditing={isEditing}
              onEdit={() => handleEditCell(row.id, "openingBalance", displayValue)}
              onSave={() => handleSaveRow(row.id, "vendors")}
              onCancel={() => handleCancelEdit(row.id)}
              onChange={(val) => handleCellChange(row.id, "openingBalance", val)}
              isSaving={savingRows.has(row.id)}
              validationError={validationError}
            />
          );
        },
      },
      {
        accessorKey: "crateBalance",
        header: "Crate Balance",
        cell: (value: number | null, row: Vendor) => {
          const isEditing = editingRows.has(row.id) && editingRows.get(row.id)?.openingCrateBalance !== undefined;
          const editValue = editingRows.get(row.id)?.openingCrateBalance;
          const displayValue = (row as any).openingCrateBalance !== undefined ? (row as any).openingCrateBalance : value;
          const validationError = validationErrors.get(row.id)?.openingCrateBalance;

          return (
            <EditableCell
              value={isEditing ? editValue || "" : displayValue}
              entityId={row.id}
              field="openingCrateBalance"
              type="integer"
              isEditing={isEditing}
              onEdit={() => handleEditCell(row.id, "openingCrateBalance", displayValue)}
              onSave={() => handleSaveRow(row.id, "vendors")}
              onCancel={() => handleCancelEdit(row.id)}
              onChange={(val) => handleCellChange(row.id, "openingCrateBalance", val)}
              isSaving={savingRows.has(row.id)}
              validationError={validationError}
            />
          );
        },
      },
      {
        accessorKey: "openingDate", // Use openingDate with fallback to createdAt
        header: "Opening Date",
        cell: (value: Date | null, row: Vendor) => {
          const isEditing = editingRows.has(row.id) && editingRows.get(row.id)?.openingDate !== undefined;
          const editValue = editingRows.get(row.id)?.openingDate;
          // Use openingDate if available, fallback to createdAt
          const dateValue = value || (row as any).createdAt;
          const displayValue = formatDateForInput(dateValue);
          const validationError = validationErrors.get(row.id)?.openingDate;

          return (
            <EditableCell
              value={isEditing ? editValue || "" : displayValue}
              entityId={row.id}
              field="openingDate"
              type="date"
              isEditing={isEditing}
              onEdit={() => handleEditCell(row.id, "openingDate", displayValue)}
              onSave={() => handleSaveRow(row.id, "vendors")}
              onCancel={() => handleCancelEdit(row.id)}
              onChange={(val) => handleCellChange(row.id, "openingDate", val)}
              isSaving={savingRows.has(row.id)}
              validationError={validationError}
            />
          );
        },
      },
      {
        accessorKey: "isActive",
        header: "Status",
        cell: (value: boolean) => (
          <Badge variant={value ? "default" : "secondary"}>
            {value ? "Active" : "Inactive"}
          </Badge>
        ),
      },
      {
        accessorKey: "id",
        header: "Actions",
        cell: (value: string, row: Vendor) => {
          const editData = editingRows.get(row.id);
          const isDirty = editData?.isDirty;
          const isSaving = savingRows.has(row.id);

          if (isDirty) {
            return (
              <Button
                size="sm"
                onClick={() => handleSaveRow(row.id, "vendors")}
                disabled={isSaving}
                className="h-8"
              >
                {isSaving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}
                Save
              </Button>
            );
          }

          return null;
        },
      },
    ],
    [editingRows, savingRows]
  );

  const retailersColumns = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Retailer Name",
        cell: (value: string) => <span className="font-medium">{value}</span>,
      },
      {
        accessorKey: "udhaaarBalance",
        header: "Udhaar Balance",
        cell: (value: string | null, row: Retailer) => {
          const isEditing = editingRows.has(row.id) && editingRows.get(row.id)?.openingUdhaaarBalance !== undefined;
          const editValue = editingRows.get(row.id)?.openingUdhaaarBalance;
          const displayValue = (row as any).openingUdhaaarBalance || value;
          const validationError = validationErrors.get(row.id)?.openingUdhaaarBalance;

          return (
            <EditableCell
              value={isEditing ? editValue || "" : displayValue}
              entityId={row.id}
              field="openingUdhaaarBalance"
              type="number"
              isEditing={isEditing}
              onEdit={() => handleEditCell(row.id, "openingUdhaaarBalance", displayValue)}
              onSave={() => handleSaveRow(row.id, "retailers")}
              onCancel={() => handleCancelEdit(row.id)}
              onChange={(val) => handleCellChange(row.id, "openingUdhaaarBalance", val)}
              isSaving={savingRows.has(row.id)}
              validationError={validationError}
            />
          );
        },
      },
      {
        accessorKey: "crateBalance",
        header: "Crate Balance",
        cell: (value: number | null, row: Retailer) => {
          const isEditing = editingRows.has(row.id) && editingRows.get(row.id)?.openingCrateBalance !== undefined;
          const editValue = editingRows.get(row.id)?.openingCrateBalance;
          const displayValue = (row as any).openingCrateBalance !== undefined ? (row as any).openingCrateBalance : value;
          const validationError = validationErrors.get(row.id)?.openingCrateBalance;

          return (
            <EditableCell
              value={isEditing ? editValue || "" : displayValue}
              entityId={row.id}
              field="openingCrateBalance"
              type="integer"
              isEditing={isEditing}
              onEdit={() => handleEditCell(row.id, "openingCrateBalance", displayValue)}
              onSave={() => handleSaveRow(row.id, "retailers")}
              onCancel={() => handleCancelEdit(row.id)}
              onChange={(val) => handleCellChange(row.id, "openingCrateBalance", val)}
              isSaving={savingRows.has(row.id)}
              validationError={validationError}
            />
          );
        },
      },
      {
        accessorKey: "openingDate", // Use openingDate with fallback to createdAt
        header: "Opening Date",
        cell: (value: Date | null, row: Retailer) => {
          const isEditing = editingRows.has(row.id) && editingRows.get(row.id)?.openingDate !== undefined;
          const editValue = editingRows.get(row.id)?.openingDate;
          // Use openingDate if available, fallback to createdAt
          const dateValue = value || (row as any).createdAt;
          const displayValue = formatDateForInput(dateValue);
          const validationError = validationErrors.get(row.id)?.openingDate;

          return (
            <EditableCell
              value={isEditing ? editValue || "" : displayValue}
              entityId={row.id}
              field="openingDate"
              type="date"
              isEditing={isEditing}
              onEdit={() => handleEditCell(row.id, "openingDate", displayValue)}
              onSave={() => handleSaveRow(row.id, "retailers")}
              onCancel={() => handleCancelEdit(row.id)}
              onChange={(val) => handleCellChange(row.id, "openingDate", val)}
              isSaving={savingRows.has(row.id)}
              validationError={validationError}
            />
          );
        },
      },
      {
        accessorKey: "isActive",
        header: "Status",
        cell: (value: boolean) => (
          <Badge variant={value ? "default" : "secondary"}>
            {value ? "Active" : "Inactive"}
          </Badge>
        ),
      },
      {
        accessorKey: "id",
        header: "Actions",
        cell: (value: string, row: Retailer) => {
          const editData = editingRows.get(row.id);
          const isDirty = editData?.isDirty;
          const isSaving = savingRows.has(row.id);

          if (isDirty) {
            return (
              <Button
                size="sm"
                onClick={() => handleSaveRow(row.id, "retailers")}
                disabled={isSaving}
                className="h-8"
              >
                {isSaving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}
                Save
              </Button>
            );
          }

          return null;
        },
      },
    ],
    [editingRows, savingRows]
  );

  const bankAccountsColumns = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Account Name",
        cell: (value: string) => <span className="font-medium">{value}</span>,
      },
      {
        accessorKey: "accountNumber",
        header: "Account Number",
        cell: (value: string) => <span className="text-sm text-muted-foreground">{value}</span>,
      },
      {
        accessorKey: "accountType",
        header: "Type",
        cell: (value: string) => <Badge variant="outline">{value}</Badge>,
      },
      {
        accessorKey: "balance",
        header: "Opening Balance",
        cell: (value: string | null, row: BankAccount) => {
          const isEditing = editingRows.has(row.id) && editingRows.get(row.id)?.openingBalance !== undefined;
          const editValue = editingRows.get(row.id)?.openingBalance;
          const displayValue = (row as any).openingBalance || value;
          const validationError = validationErrors.get(row.id)?.openingBalance;

          return (
            <EditableCell
              value={isEditing ? editValue || "" : displayValue}
              entityId={row.id}
              field="openingBalance"
              type="number"
              isEditing={isEditing}
              onEdit={() => handleEditCell(row.id, "openingBalance", displayValue)}
              onSave={() => handleSaveRow(row.id, "bank-accounts")}
              onCancel={() => handleCancelEdit(row.id)}
              onChange={(val) => handleCellChange(row.id, "openingBalance", val)}
              isSaving={savingRows.has(row.id)}
              validationError={validationError}
            />
          );
        },
      },
      {
        accessorKey: "openingDate", // Use openingDate with fallback to createdAt
        header: "Opening Date",
        cell: (value: Date | null, row: BankAccount) => {
          const isEditing = editingRows.has(row.id) && editingRows.get(row.id)?.openingDate !== undefined;
          const editValue = editingRows.get(row.id)?.openingDate;
          // Use openingDate if available, fallback to createdAt
          const dateValue = value || (row as any).createdAt;
          const displayValue = formatDateForInput(dateValue);
          const validationError = validationErrors.get(row.id)?.openingDate;

          return (
            <EditableCell
              value={isEditing ? editValue || "" : displayValue}
              entityId={row.id}
              field="openingDate"
              type="date"
              isEditing={isEditing}
              onEdit={() => handleEditCell(row.id, "openingDate", displayValue)}
              onSave={() => handleSaveRow(row.id, "bank-accounts")}
              onCancel={() => handleCancelEdit(row.id)}
              onChange={(val) => handleCellChange(row.id, "openingDate", val)}
              isSaving={savingRows.has(row.id)}
              validationError={validationError}
            />
          );
        },
      },
      {
        accessorKey: "isActive",
        header: "Status",
        cell: (value: boolean) => (
          <Badge variant={value ? "default" : "secondary"}>
            {value ? "Active" : "Inactive"}
          </Badge>
        ),
      },
      {
        accessorKey: "id",
        header: "Actions",
        cell: (value: string, row: BankAccount) => {
          const editData = editingRows.get(row.id);
          const isDirty = editData?.isDirty;
          const isSaving = savingRows.has(row.id);

          if (isDirty) {
            return (
              <Button
                size="sm"
                onClick={() => handleSaveRow(row.id, "bank-accounts")}
                disabled={isSaving}
                className="h-8"
              >
                {isSaving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}
                Save
              </Button>
            );
          }

          return null;
        },
      },
    ],
    [editingRows, savingRows]
  );

  return (
    <PermissionGuard permission={PERMISSIONS.MANAGE_VENDORS}>
      <AppLayout>
        <div className="flex-1 flex flex-col">
          {/* Header */}
          <header className="bg-card border-b border-border px-4 sm:px-4 py-2">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-xl sm:text-2xl font-semibold text-foreground">Opening Balances</h2>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  Manage opening balances for vendors, retailers, and bank accounts
                </p>
              </div>
              {selectedRows.size > 0 && activeTab !== "cash" && (
                <Button onClick={handleBatchUpdate} disabled={isBatchUpdating} className="w-full sm:w-auto">
                  {isBatchUpdating ? (
                    <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-4 w-4" />
                  )}
                  Batch Update ({selectedRows.size})
                </Button>
              )}
            </div>
          </header>

          {/* Content */}
          <main className="flex-1 overflow-auto p-3 sm:p-4">
            {/* Batch Progress Alert */}
            {isBatchUpdating && (
              <Alert className="mb-6">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                  <div className="space-y-2">
                    <p className="font-medium">
                      Updating {batchProgress.current} of {batchProgress.total}...
                    </p>
                    <Progress
                      value={(batchProgress.current / batchProgress.total) * 100}
                      className="w-full"
                    />
                    {batchProgress.failed > 0 && (
                      <p className="text-sm text-destructive">
                        Stopped at first failure. {batchProgress.current - batchProgress.failed} succeeded.
                      </p>
                    )}
                  </div>
                </AlertDescription>
              </Alert>
            )}

            {/* Rollback Option */}
            {successfulUpdates.size > 0 && !isBatchUpdating && (
              <Alert variant="destructive" className="mb-6">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription className="flex items-center justify-between">
                  <span>
                    Batch update partially failed. {successfulUpdates.size} updates succeeded.
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleRollbackBatchUpdate}
                  >
                    Revert Successful Updates
                  </Button>
                </AlertDescription>
              </Alert>
            )}

          {/* Tabs Section */}
          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)}>
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="vendors" className="flex items-center gap-2">
                <Store className="h-4 w-4" />
                Vendors
              </TabsTrigger>
              <TabsTrigger value="retailers" className="flex items-center gap-2">
                <Users className="h-4 w-4" />
                Retailers
              </TabsTrigger>
              <TabsTrigger value="bank-accounts" className="flex items-center gap-2">
                <Landmark className="h-4 w-4" />
                Bank Accounts
              </TabsTrigger>
              <TabsTrigger value="cash" className="flex items-center gap-2">
                <Wallet className="h-4 w-4" />
                Cash
              </TabsTrigger>
            </TabsList>

            {/* Vendors Tab */}
            <TabsContent value="vendors" className="space-y-4">
              {/* Summary Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Total Vendors</CardTitle>
                    <Users className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{vendorsSummary.total}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Opening Balance (Current Page)</CardTitle>
                    <TrendingUp className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">
                      ₹{vendorsSummary.totalOpeningBalance.toLocaleString("en-IN")}
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Active Vendors</CardTitle>
                    <Check className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{vendorsSummary.activeCount}</div>
                  </CardContent>
                </Card>
              </div>

              {/* Data Table */}
              <Card>
                <CardHeader>
                  <div className="flex flex-col gap-3">
                    <CardTitle>Vendor Opening Balances</CardTitle>
                    <div className="flex flex-col sm:flex-row gap-3">
                      <div className="flex-1">
                        <div className="relative">
                          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                          <Input
                            placeholder="Search vendors..."
                            value={vendorsSearchInput}
                            onChange={(e) => {
                              setVendorsSearchInput(e.target.value);
                              setVendorsPaginationOptions((prev) => ({
                                ...prev,
                                search: e.target.value,
                                page: 1,
                              }));
                            }}
                            className="pl-8"
                          />
                        </div>
                      </div>
                      <Select
                        value={vendorsPaginationOptions.status || "all"}
                        onValueChange={(value) =>
                          setVendorsPaginationOptions((prev: any) => ({
                            ...prev,
                            status: value === "all" ? undefined : value,
                            page: 1,
                          }))
                        }
                      >
                        <SelectTrigger className="w-full sm:w-[180px]">
                          <SelectValue placeholder="Filter by status" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All</SelectItem>
                          <SelectItem value="active">Active</SelectItem>
                          <SelectItem value="inactive">Inactive</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <DataTable
                    columns={vendorsColumns}
                    data={vendorsQuery.data?.data || []}
                    paginationMetadata={vendorsQuery.data?.pagination}
                    enableRowSelection={true}
                    selectionMode="global"
                    rowKey="id"
                    onRowSelectIds={(ids) => setSelectedRows(new Set(ids as string[]))}
                    onPageChange={(page: number) =>
                      setVendorsPaginationOptions((prev) => ({ ...prev, page }))
                    }
                    onPageSizeChange={(limit: number) =>
                      setVendorsPaginationOptions((prev) => ({ ...prev, limit, page: 1 }))
                    }
                    onSortChange={(sortBy: string, sortOrder: string) =>
                      setVendorsPaginationOptions((prev) => ({
                        ...prev,
                        sortBy,
                        sortOrder: sortOrder as "asc" | "desc",
                      }))
                    }
                    isLoading={vendorsQuery.isLoading}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            {/* Retailers Tab */}
            <TabsContent value="retailers" className="space-y-4">
              {/* Summary Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Total Retailers</CardTitle>
                    <Users className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{retailersSummary.total}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Opening Balance (Current Page)</CardTitle>
                    <TrendingUp className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">
                      ₹{retailersSummary.totalOpeningBalance.toLocaleString("en-IN")}
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Active Retailers</CardTitle>
                    <Check className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{retailersSummary.activeCount}</div>
                  </CardContent>
                </Card>
              </div>

              {/* Data Table */}
              <Card>
                <CardHeader>
                  <div className="flex flex-col gap-3">
                    <CardTitle>Retailer Opening Balances</CardTitle>
                    <div className="flex flex-col sm:flex-row gap-3">
                      <div className="flex-1">
                        <div className="relative">
                          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                          <Input
                            placeholder="Search retailers..."
                            value={retailersSearchInput}
                            onChange={(e) => {
                              setRetailersSearchInput(e.target.value);
                              setRetailersPaginationOptions((prev) => ({
                                ...prev,
                                search: e.target.value,
                                page: 1,
                              }));
                            }}
                            className="pl-8"
                          />
                        </div>
                      </div>
                      <Select
                        value={retailersPaginationOptions.status || "all"}
                        onValueChange={(value) =>
                          setRetailersPaginationOptions((prev: any) => ({
                            ...prev,
                            status: value === "all" ? undefined : value,
                            page: 1,
                          }))
                        }
                      >
                        <SelectTrigger className="w-full sm:w-[180px]">
                          <SelectValue placeholder="Filter by status" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All</SelectItem>
                          <SelectItem value="active">Active</SelectItem>
                          <SelectItem value="inactive">Inactive</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <DataTable
                    columns={retailersColumns}
                    data={retailersQuery.data?.data || []}
                    paginationMetadata={retailersQuery.data?.pagination}
                    enableRowSelection={true}
                    selectionMode="global"
                    rowKey="id"
                    onRowSelectIds={(ids) => setSelectedRows(new Set(ids as string[]))}
                    onPageChange={(page: number) =>
                      setRetailersPaginationOptions((prev) => ({ ...prev, page }))
                    }
                    onPageSizeChange={(limit: number) =>
                      setRetailersPaginationOptions((prev) => ({ ...prev, limit, page: 1 }))
                    }
                    onSortChange={(sortBy: string, sortOrder: string) =>
                      setRetailersPaginationOptions((prev) => ({
                        ...prev,
                        sortBy,
                        sortOrder: sortOrder as "asc" | "desc",
                      }))
                    }
                    isLoading={retailersQuery.isLoading}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            {/* Bank Accounts Tab */}
            <TabsContent value="bank-accounts" className="space-y-4">
              {/* Summary Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Total Accounts</CardTitle>
                    <Landmark className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{bankAccountsSummary.total}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Opening Balance (Current Page)</CardTitle>
                    <TrendingUp className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">
                      ₹{bankAccountsSummary.totalOpeningBalance.toLocaleString("en-IN")}
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Active Accounts</CardTitle>
                    <Check className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{bankAccountsSummary.activeCount}</div>
                  </CardContent>
                </Card>
              </div>

              {/* Data Table */}
              <Card>
                <CardHeader>
                  <div className="flex flex-col gap-3">
                    <CardTitle>Bank Account Opening Balances</CardTitle>
                    <div className="flex flex-col sm:flex-row gap-3">
                      <div className="flex-1">
                        <div className="relative">
                          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                          <Input
                            placeholder="Search bank accounts..."
                            value={bankAccountsSearchInput}
                            onChange={(e) => {
                              setBankAccountsSearchInput(e.target.value);
                              setBankAccountsPaginationOptions((prev) => ({
                                ...prev,
                                search: e.target.value,
                                page: 1,
                              }));
                            }}
                            className="pl-8"
                          />
                        </div>
                      </div>
                      <Select
                        value={bankAccountsPaginationOptions.status || "all"}
                        onValueChange={(value) =>
                          setBankAccountsPaginationOptions((prev: any) => ({
                            ...prev,
                            status: value === "all" ? undefined : value,
                            page: 1,
                          }))
                        }
                      >
                        <SelectTrigger className="w-full sm:w-[180px]">
                          <SelectValue placeholder="Filter by status" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All</SelectItem>
                          <SelectItem value="active">Active</SelectItem>
                          <SelectItem value="inactive">Inactive</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <DataTable
                    columns={bankAccountsColumns}
                    data={bankAccountsQuery.data?.data || []}
                    paginationMetadata={bankAccountsQuery.data?.pagination}
                    enableRowSelection={true}
                    selectionMode="global"
                    rowKey="id"
                    onRowSelectIds={(ids) => setSelectedRows(new Set(ids as string[]))}
                    onPageChange={(page: number) =>
                      setBankAccountsPaginationOptions((prev) => ({ ...prev, page }))
                    }
                    onPageSizeChange={(limit: number) =>
                      setBankAccountsPaginationOptions((prev) => ({ ...prev, limit, page: 1 }))
                    }
                    onSortChange={(sortBy: string, sortOrder: string) =>
                      setBankAccountsPaginationOptions((prev) => ({
                        ...prev,
                        sortBy,
                        sortOrder: sortOrder as "asc" | "desc",
                      }))
                    }
                    isLoading={bankAccountsQuery.isLoading}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            {/* Cash Tab */}
            <TabsContent value="cash" className="space-y-4">
              {/* Summary Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Current Cash Balance</CardTitle>
                    <Wallet className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">
                      ₹{cashSummaryStats.totalCashBalance.toLocaleString("en-IN")}
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Opening Balance Status</CardTitle>
                    <Check className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">
                      {cashSummaryStats.hasOpeningBalance ? "Set" : "Not Set"}
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Cash Opening Balance Form */}
              <Card>
                <CardHeader>
                  <CardTitle>Cash Opening Balance</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="space-y-2">
                      <Label htmlFor="cash-opening-balance">Opening Balance (₹)</Label>
                      <Input
                        id="cash-opening-balance"
                        type="text"
                        placeholder="0.00"
                        value={cashOpeningBalanceData.openingBalance || ""}
                        onChange={(e) => {
                          const value = e.target.value;
                          // Allow empty string or valid numbers (including decimals)
                          if (value === "" || /^\d*\.?\d*$/.test(value)) {
                            setCashOpeningBalanceData((prev) => ({
                              ...prev,
                              openingBalance: value,
                              isDirty: true,
                            }));
                          }
                        }}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="cash-opening-date">Opening Date</Label>
                      <Input
                        id="cash-opening-date"
                        type="date"
                        value={cashOpeningBalanceData.openingDate || ""}
                        onChange={(e) => {
                          setCashOpeningBalanceData((prev) => ({
                            ...prev,
                            openingDate: e.target.value,
                            isDirty: true,
                          }));
                        }}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="cash-notes">Notes</Label>
                      <Input
                        id="cash-notes"
                        type="text"
                        placeholder="Optional notes..."
                        value={cashOpeningBalanceData.notes || ""}
                        onChange={(e) => {
                          setCashOpeningBalanceData((prev) => ({
                            ...prev,
                            notes: e.target.value,
                            isDirty: true,
                          }));
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <Button
                      onClick={handleSaveCashOpeningBalance}
                      disabled={!cashOpeningBalanceData.isDirty || isSavingCash}
                    >
                      {isSavingCash ? (
                        <>
                          <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        <>
                          <Save className="mr-2 h-4 w-4" />
                          Save Cash Opening Balance
                        </>
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
          </main>
        </div>
      </AppLayout>
    </PermissionGuard>
  );
}
