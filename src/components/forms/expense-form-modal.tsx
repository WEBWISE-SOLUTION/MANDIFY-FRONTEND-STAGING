import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { type ExpenseWithCategory } from "../../../../shared/schema";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { authenticatedApiRequest } from "@/lib/auth";
import { logMutationError, logFormError } from "@/lib/error-logger";
import { format } from "date-fns";
import { z } from "zod";

// Schema Definition
const expenseSchema = z.object({
  categoryId: z.string().min(1, "Category is required"),
  description: z.string().min(1, "Description is required"),
  amount: z.number().min(0.01, "Amount must be greater than 0"),
  paymentDate: z.string().min(1, "Payment date is required"),
  paymentMode: z.enum(["Cash", "Bank", "UPI", "Card"]),
  bankAccountId: z.string().optional(),
  notes: z.string().optional(),
});

type ExpenseFormData = z.infer<typeof expenseSchema>;

// Props Interface
interface ExpenseFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
  editingExpense?: ExpenseWithCategory | null;
  onClose?: () => void;
}

export default function ExpenseFormModal({
  open,
  onOpenChange,
  onSuccess,
  editingExpense,
  onClose,
}: ExpenseFormModalProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  // Form Initialization
  const form = useForm<ExpenseFormData>({
    resolver: zodResolver(expenseSchema),
    defaultValues: {
      categoryId: "",
      description: "",
      amount: 0,
      paymentDate: format(new Date(), "yyyy-MM-dd"),
      paymentMode: "Cash",
      bankAccountId: "",
      notes: "",
    },
  });

  // Form Reset Effect
  useEffect(() => {
    if (!open) {
      form.reset({
        categoryId: "",
        description: "",
        amount: 0,
        paymentDate: format(new Date(), "yyyy-MM-dd"),
        paymentMode: "Cash",
        bankAccountId: "",
        notes: "",
      });
    }
  }, [open, form]);

  // Clear bank account when payment mode is Cash
  useEffect(() => {
    const subscription = form.watch((value, { name }) => {
      if (name === "paymentMode" && value.paymentMode === "Cash") {
        form.setValue("bankAccountId", "");
      }
    });
    return () => subscription.unsubscribe();
  }, [form]);

  // Populate form when editing
  useEffect(() => {
    if (editingExpense && open) {
      form.reset({
        categoryId: editingExpense.categoryId,
        description: editingExpense.description,
        amount: parseFloat(editingExpense.amount),
        paymentDate: format(new Date(editingExpense.paymentDate), "yyyy-MM-dd"),
        paymentMode: editingExpense.paymentMode as "Cash" | "Bank" | "UPI" | "Card",
        bankAccountId: editingExpense.bankAccountId || "",
        notes: editingExpense.notes || "",
      });
    }
  }, [editingExpense, open, form]);

  // Data Fetching
  const categoriesQuery = useQuery({
    queryKey: ["/api/expense-categories"],
    queryFn: async () => {
      const response = await authenticatedApiRequest("GET", "/api/expense-categories");
      return response.json();
    },
    enabled: open,
  });

  const bankAccountsQuery = useQuery({
    queryKey: ["/api/bank-accounts"],
    queryFn: async () => {
      const response = await authenticatedApiRequest("GET", "/api/bank-accounts");
      return response.json();
    },
    enabled: open,
  });

  const categories = categoriesQuery.data || [];
  const bankAccounts = bankAccountsQuery.data || [];

  // Mutation Setup - relies on query invalidation to refresh the paginated list
  const createExpenseMutation = useMutation({
    mutationFn: async (data: ExpenseFormData) => {
      const expenseData = {
        ...data,
        amount: data.amount.toFixed(2),
        bankAccountId: data.paymentMode === "Cash" ? null : (data.bankAccountId || null),
      };
      const response = await authenticatedApiRequest("POST", "/api/expenses", expenseData);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Expense added",
        description: "New expense has been recorded successfully",
      });
      onOpenChange(false);
      form.reset();
      queryClient.invalidateQueries({ queryKey: ["/api/expenses"] });
      if (onSuccess) {
        onSuccess();
      }
      if (onClose) {
        onClose();
      }
    },
    onError: (error: any) => {
      logMutationError(error, "createExpense");
      toast({
        title: "Error",
        description: error.message || "Failed to create expense. Please try again.",
        variant: "destructive",
      });
    },
  });

  const updateExpenseMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: ExpenseFormData }) => {
      const expenseData = {
        ...data,
        amount: data.amount.toFixed(2),
        bankAccountId: data.paymentMode === "Cash" ? null : (data.bankAccountId || null),
      };
      const response = await authenticatedApiRequest("PUT", `/api/expenses/${id}`, expenseData);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Expense updated",
        description: "Expense has been updated successfully",
      });
      onOpenChange(false);
      form.reset();
      queryClient.invalidateQueries({ queryKey: ["/api/expenses"] });
      if (onSuccess) {
        onSuccess();
      }
      if (onClose) {
        onClose();
      }
    },
    onError: (error: any) => {
      logMutationError(error, "updateExpense");
      toast({
        title: "Error",
        description: error.message || "Failed to update expense. Please try again.",
        variant: "destructive",
      });
    },
  });

  // Form Submission Handler
  const onSubmit = async (data: ExpenseFormData) => {
    try {
      if (editingExpense) {
        await updateExpenseMutation.mutateAsync({ id: editingExpense.id, data });
      } else {
        await createExpenseMutation.mutateAsync(data);
      }
    } catch (error: any) {
      logFormError(error, "expenseForm");
      toast({
        title: "Error",
        description: error.message || "Failed to submit expense form",
        variant: "destructive",
      });
    }
  };

  // Handler to close dialog and reset parent state
  const handleClose = () => {
    onOpenChange(false);
    onClose?.();
  };

  return (
    <Dialog open={open} onOpenChange={(open) => {
      if (!open) {
        handleClose();
      } else {
        onOpenChange(open);
      }
    }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editingExpense ? "Edit Expense" : "Add New Expense"}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            {/* Category Field */}
            <FormField
              control={form.control}
              name="categoryId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Category</FormLabel>
                  <Select
                    onValueChange={field.onChange}
                    defaultValue={field.value}
                  >
                    <FormControl>
                      <SelectTrigger data-testid="select-expense-category">
                        <SelectValue placeholder="Select a category" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {categories.map((category: any) => (
                        <SelectItem key={category.id} value={category.id}>
                          {category.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Description Field */}
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Description</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Enter expense description"
                      data-testid="input-description"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Amount and Date Fields */}
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Amount</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="₹ 0.00"
                        data-testid="input-amount"
                        {...field}
                        onChange={(e) =>
                          field.onChange(parseFloat(e.target.value) || 0)
                        }
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="paymentDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Payment Date</FormLabel>
                    <FormControl>
                      <Input
                        type="date"
                        data-testid="input-payment-date"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {/* Payment Mode and Bank Account Fields */}
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="paymentMode"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Payment Mode</FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      defaultValue={field.value}
                    >
                      <FormControl>
                        <SelectTrigger data-testid="select-payment-mode">
                          <SelectValue placeholder="Select payment mode" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="Cash">Cash</SelectItem>
                        <SelectItem value="Bank">Bank</SelectItem>
                        <SelectItem value="UPI">UPI</SelectItem>
                        <SelectItem value="Card">Card</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {form.watch("paymentMode") !== "Cash" && (
                <FormField
                  control={form.control}
                  name="bankAccountId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Bank Account</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        defaultValue={field.value}
                      >
                        <FormControl>
                          <SelectTrigger data-testid="select-bank-account">
                            <SelectValue placeholder="Select bank account" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {bankAccounts.map((account: any) => (
                            <SelectItem key={account.id} value={account.id}>
                              {account.bankName} - {account.accountNumber.slice(-4)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            </div>

            {/* Notes Field */}
            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Notes</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Additional notes..."
                      data-testid="input-notes"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Action Buttons */}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleClose}
                data-testid="button-cancel"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createExpenseMutation.isPending || updateExpenseMutation.isPending}
                data-testid="button-submit"
              >
                {editingExpense 
                  ? (updateExpenseMutation.isPending ? "Saving..." : "Save Changes")
                  : (createExpenseMutation.isPending ? "Adding..." : "Add Expense")
                }
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
