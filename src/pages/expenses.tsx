import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useOptimisticMutation, optimisticDelete, optimisticCreate } from "@/hooks/use-optimistic-mutation";
import AppLayout from "@/components/layout/app-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { type PaginationOptions, type PaginatedResult, type ExpenseWithCategory } from "../../../shared/schema";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/ui/data-table";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useToast } from "@/hooks/use-toast";
import { authenticatedApiRequest } from "@/lib/auth";
import { logEventHandlerError, logMutationError, logFormError } from "@/lib/error-logger";
import { z } from "zod";
import { 
  Plus, 
  Edit, 
  Trash2, 
  Pencil,
  Receipt, 
  TrendingDown, 
  Calendar, 
  IndianRupee,
  Tag,
  FileText,
  CreditCard,
  Search
} from "lucide-react";
import { format } from "date-fns";
import { SkeletonCard, SkeletonTable } from "@/components/ui/skeleton-loaders";
import { Skeleton } from "@/components/ui/skeleton";
import ConfirmationDialog from "@/components/ui/confirmation-dialog";
import ExpenseFormModal from "@/components/forms/expense-form-modal";

const expenseCategorySchema = z.object({
  name: z.string().min(1, "Category name is required"),
  description: z.string().optional(),
});

type ExpenseCategoryFormData = z.infer<typeof expenseCategorySchema>;

export default function ExpenseManagement() {
  const [expenseDialogOpen, setExpenseDialogOpen] = useState(false);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<any>(null);
  const [editingCategory, setEditingCategory] = useState<any>(null);
  const [paginationOptions, setPaginationOptions] = useState<PaginationOptions>({
    page: 1,
    limit: 10,
    search: "",
    sortBy: "paymentDate",
    sortOrder: "desc",
  });
  const [searchInput, setSearchInput] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedPaymentMode, setSelectedPaymentMode] = useState("all");
  const [deleteCategoryConfirm, setDeleteCategoryConfirm] = useState<{
    open: boolean;
    categoryId: string;
    categoryName: string;
  }>({
    open: false,
    categoryId: "",
    categoryName: ""
  });
  const [deleteExpenseConfirm, setDeleteExpenseConfirm] = useState<{
    open: boolean;
    expenseId: string;
    expenseDescription: string;
  }>({
    open: false,
    expenseId: "",
    expenseDescription: ""
  });
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const categoryForm = useForm<ExpenseCategoryFormData>({
    resolver: zodResolver(expenseCategorySchema),
    defaultValues: {
      name: "",
      description: "",
    },
  });

  // Fetch data
  const { data: expensesResult, isLoading: expensesLoading, isFetching: expensesFetching, isError, error } = useQuery<PaginatedResult<ExpenseWithCategory>>({
    queryKey: ["/api/expenses", paginationOptions, selectedCategory, selectedPaymentMode],
    placeholderData: (prevData) => prevData,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (paginationOptions.page) params.append('page', paginationOptions.page.toString());
      if (paginationOptions.limit) params.append('limit', paginationOptions.limit.toString());
      if (paginationOptions.search) params.append('search', paginationOptions.search);
      if (paginationOptions.sortBy) params.append('sortBy', paginationOptions.sortBy);
      if (paginationOptions.sortOrder) params.append('sortOrder', paginationOptions.sortOrder);
      if (selectedCategory !== "all") params.append('categoryId', selectedCategory);
      if (selectedPaymentMode !== "all") params.append('paymentMode', selectedPaymentMode);
      
      const response = await authenticatedApiRequest("GET", `/api/expenses?${params.toString()}`);
      return response.json();
    },
  });

  const { data: categories = [], isLoading: categoriesLoading, isFetching: categoriesFetching, isError: categoriesError, error: categoriesErrorMessage } = useQuery({
    queryKey: ["/api/expense-categories"],
    queryFn: async () => {
      const response = await authenticatedApiRequest("GET", "/api/expense-categories");
      return response.json();
    },
  });

  // Pagination handlers
  const handlePageChange = (page: number) => {
    setPaginationOptions(prev => ({ ...prev, page }));
  };

  const handlePageSizeChange = (limit: number) => {
    setPaginationOptions(prev => ({ ...prev, limit, page: 1 }));
  };

  const handleSearchChange = (search: string) => {
    setPaginationOptions(prev => ({ ...prev, search, page: 1 }));
  };

  const handleSortChange = (sortBy: string, sortOrder: string) => {
    setPaginationOptions(prev => ({ ...prev, sortBy, sortOrder: sortOrder as 'asc' | 'desc' }));
  };

  const handleCategoryFilterChange = (category: string) => {
    setSelectedCategory(category);
    setPaginationOptions(prev => ({ ...prev, page: 1 }));
  };

  const handlePaymentModeFilterChange = (paymentMode: string) => {
    setSelectedPaymentMode(paymentMode);
    setPaginationOptions(prev => ({ ...prev, page: 1 }));
  };

  const handleSearchInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setSearchInput(value);
    handleSearchChange(value);
  };

  // Category mutations - using optimistic updates
  const createCategoryMutation = useOptimisticMutation({
    mutationFn: async (data: ExpenseCategoryFormData) => {
      const response = await authenticatedApiRequest("POST", "/api/expense-categories", data);
      return response.json();
    },
    queryKey: ["/api/expense-categories"],
    updateFn: (old, variables: ExpenseCategoryFormData) => {
      const optimisticCategory = {
        id: `temp-${Date.now()}`,
        ...variables,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      // For array-based queries (not paginated)
      if (Array.isArray(old)) {
        return [optimisticCategory, ...old];
      }
      // For paginated queries
      return optimisticCreate(old, optimisticCategory);
    },
    onSuccess: () => {
      toast({
        title: "Category created",
        description: "New expense category has been created successfully",
      });
      setCategoryDialogOpen(false);
      categoryForm.reset();
      // Invalidate all category queries to refresh the list
      queryClient.invalidateQueries({ queryKey: ["/api/expense-categories"] });
    },
    onError: (error) => {
      logMutationError(error, 'createExpenseCategory');
      const errorMessage = error instanceof Error ? error.message : "Failed to create category";
      toast.error("Error", errorMessage, {
        onRetry: () => createCategoryMutation.mutateAsync(createCategoryMutation.variables!),
      });
    },
  });

  const updateCategoryMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<ExpenseCategoryFormData> }) => {
      const response = await authenticatedApiRequest("PUT", `/api/expense-categories/${id}`, data);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Category updated",
        description: "Expense category has been updated successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/expense-categories"] });
      setCategoryDialogOpen(false);
      setEditingCategory(null);
      categoryForm.reset();
    },
    onError: (error) => {
      logMutationError(error, 'updateExpenseCategory');
      const errorMessage = error instanceof Error ? error.message : "Failed to update category";
      toast.error("Error", errorMessage, {
        onRetry: () => updateCategoryMutation.mutateAsync(updateCategoryMutation.variables!),
      });
    },
  });

  const deleteCategoryMutation = useOptimisticMutation<void, string>({
    mutationFn: async (id) => { await authenticatedApiRequest("DELETE", `/api/expense-categories/${id}`); },
    queryKey: ["/api/expense-categories"],
    updateFn: (old, id) => optimisticDelete(old, id),
    onSuccess: () => {
      toast({
        title: "Category deleted",
        description: "Expense category has been deleted successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/expense-categories"] });
    },
    onError: (error) => {
      logMutationError(error, 'deleteExpenseCategory');
      toast.error("Error", error.message || "Failed to delete category", {
        onRetry: () => deleteCategoryMutation.mutateAsync(deleteCategoryMutation.variables!),
      });
    },
  });

  const deleteExpenseMutation = useOptimisticMutation<void, string>({
    mutationFn: async (id) => { await authenticatedApiRequest("DELETE", `/api/expenses/${id}`); },
    queryKey: ["/api/expenses", paginationOptions, selectedCategory, selectedPaymentMode],
    updateFn: (old, id) => optimisticDelete(old, id),
    onSuccess: () => {
      toast({
        title: "Expense deleted",
        description: "Expense has been deleted successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/expenses"] });
    },
    onError: (error) => {
      logMutationError(error, 'deleteExpense');
      toast.error("Error", error.message || "Failed to delete expense", {
        onRetry: () => deleteExpenseMutation.mutateAsync(deleteExpenseMutation.variables!),
      });
    },
  });

  const handleCreateCategory = () => {
    try {
      setEditingCategory(null);
      categoryForm.reset();
      setCategoryDialogOpen(true);
    } catch (error) {
      logEventHandlerError(error, 'handleCreateCategory');
      toast({
        title: "Error",
        description: "Failed to open new category form",
        variant: "destructive",
      });
    }
  };

  const handleEditCategory = (category: any) => {
    try {
      if (!category) {
        throw new Error('Invalid category data');
      }
      setEditingCategory(category);
      categoryForm.reset({
        name: category.name,
        description: category.description || "",
      });
      setCategoryDialogOpen(true);
    } catch (error) {
      logEventHandlerError(error, 'handleEditCategory', { categoryId: category?.id });
      toast({
        title: "Error",
        description: "Failed to open category for editing",
        variant: "destructive",
      });
    }
  };

  const handleDeleteCategory = (category: any) => {
    setDeleteCategoryConfirm({
      open: true,
      categoryId: category.id,
      categoryName: category.name
    });
  };

  const confirmDeleteCategory = async () => {
    try {
      if (!deleteCategoryConfirm.categoryId) {
        throw new Error('Invalid category ID');
      }
      
      await deleteCategoryMutation.mutateAsync(deleteCategoryConfirm.categoryId);
      setDeleteCategoryConfirm({ open: false, categoryId: "", categoryName: "" });
    } catch (error) {
      logEventHandlerError(error, 'confirmDeleteCategory', { categoryId: deleteCategoryConfirm.categoryId });
      toast({
        title: "Error",
        description: "Failed to delete category",
        variant: "destructive",
      });
    }
  };

  const handleDeleteExpense = (expense: any) => {
    setDeleteExpenseConfirm({
      open: true,
      expenseId: expense.id,
      expenseDescription: expense.description
    });
  };

  const handleEditExpense = (expense: ExpenseWithCategory) => {
    try {
      if (!expense) {
        throw new Error('Invalid expense data');
      }
      setEditingExpense(expense);
      setExpenseDialogOpen(true);
    } catch (error) {
      logEventHandlerError(error, 'handleEditExpense', { expenseId: expense?.id });
      toast({
        title: "Error",
        description: "Failed to open expense for editing",
        variant: "destructive",
      });
    }
  };

  const confirmDeleteExpense = async () => {
    try {
      if (!deleteExpenseConfirm.expenseId) {
        throw new Error('Invalid expense ID');
      }
      
      await deleteExpenseMutation.mutateAsync(deleteExpenseConfirm.expenseId);
      setDeleteExpenseConfirm({ open: false, expenseId: "", expenseDescription: "" });
    } catch (error) {
      logEventHandlerError(error, 'confirmDeleteExpense', { expenseId: deleteExpenseConfirm.expenseId });
      toast({
        title: "Error",
        description: "Failed to delete expense",
        variant: "destructive",
      });
    }
  };

  const onSubmitCategory = async (data: ExpenseCategoryFormData) => {
    try {
      if (!data || !data.name?.trim()) {
        throw new Error('Invalid category data');
      }
      
      if (editingCategory) {
        if (!editingCategory.id) {
          throw new Error('Invalid category ID for update');
        }
        await updateCategoryMutation.mutateAsync({ id: editingCategory.id, data });
      } else {
        await createCategoryMutation.mutateAsync(data);
      }
    } catch (error) {
      logFormError(error, 'expenseCategoryForm', data);
      toast({
        title: "Error",
        description: "Failed to submit category",
        variant: "destructive",
      });
    }
  };

  const getCategoryName = (categoryId: string) => {
    try {
      if (!categoryId || !categories) {
        return "Unknown Category";
      }
      const category = categories.find((c: any) => c.id === categoryId);
      return category?.name || "Unknown Category";
    } catch (error) {
      logEventHandlerError(error, 'getCategoryName', { categoryId });
      return "Error Loading Category";
    }
  };

  const getPaymentModeColor = (mode: string) => {
    try {
      if (!mode) {
        return "bg-muted";
      }
      
      switch (mode) {
        case "Cash":
          return "bg-success";
        case "Bank":
          return "bg-info";
        case "UPI":
          return "bg-info";
        case "Card":
          return "bg-warning";
        default:
          return "bg-muted";
      }
    } catch (error) {
      logEventHandlerError(error, 'getPaymentModeColor', { mode });
      return "bg-muted"; // Safe default
    }
  };

  // Extract expenses and metadata from paginated result
  const expenses = expensesResult?.data || [];
  const paginationMetadata = expensesResult?.pagination;

  // Define expense table columns
  const expenseColumns = [
    {
      accessorKey: "paymentDate",
      header: "Date",
      cell: (value: string, row: any) => {
        try {
          const dateField = row.expenseDate || row.paymentDate;
          return format(new Date(dateField), "dd/MM/yyyy");
        } catch {
          return "Invalid Date";
        }
      },
    },
    {
      accessorKey: "description",
      header: "Description",
      cell: (value: string) => <div className="font-medium">{value}</div>,
    },
    {
      accessorKey: "categoryId",
      header: "Category",
      cell: (value: string) => (
        <Badge variant="outline">{getCategoryName(value)}</Badge>
      ),
    },
    {
      accessorKey: "amount",
      header: "Amount",
      cell: (value: string) => (
        <div className="font-medium text-destructive">
          ₹{parseFloat(value).toLocaleString("en-IN")}
        </div>
      ),
    },
    {
      accessorKey: "paymentMode",
      header: "Payment Mode",
      cell: (value: string) => (
        <Badge className={getPaymentModeColor(value)}>
          {value}
        </Badge>
      ),
    },
    {
      accessorKey: "notes",
      header: "Notes",
      cell: (value: string) => value || "-",
    },
    {
      accessorKey: "id",
      header: "Actions",
      cell: (value: string, row: any) => (
        <div className="flex space-x-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleEditExpense(row)}
            data-testid={`button-edit-expense-${value}`}
            title="Edit Expense"
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleDeleteExpense(row)}
            data-testid={`button-delete-expense-${value}`}
            title="Delete Expense"
            disabled={deleteExpenseMutation.isPending}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ),
    },
  ];

  // Define category table columns  
  const categoryColumns = [
    {
      accessorKey: "name",
      header: "Name",
      cell: (value: string) => <div className="font-medium">{value}</div>,
    },
    {
      accessorKey: "description",
      header: "Description",
      cell: (value: string) => value || "-",
    },
    {
      accessorKey: "id",
      header: "Expenses Count",
      cell: (value: string) => {
        const categoryExpenses = expenses.filter((e: any) => e.categoryId === value);
        return <Badge variant="secondary">{categoryExpenses.length}</Badge>;
      },
    },
    {
      accessorKey: "id",
      header: "Total Amount",
      cell: (value: string) => {
        const categoryExpenses = expenses.filter((e: any) => e.categoryId === value);
        const categoryTotal = categoryExpenses.reduce((sum: number, exp: any) => 
          sum + parseFloat(exp.amount || "0"), 0
        );
        return <div className="font-medium">₹{categoryTotal.toLocaleString("en-IN")}</div>;
      },
    },
    {
      accessorKey: "id",
      header: "Actions",
      cell: (value: string, row: any) => (
        <div className="flex space-x-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleEditCategory(row)}
            data-testid={`button-edit-category-${value}`}
            title="Edit Category"
          >
            <Edit className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleDeleteCategory(row)}
            data-testid={`button-delete-category-${value}`}
            title="Delete Category"
            disabled={deleteCategoryMutation.isPending}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ),
    },
  ];

  // Calculate summary stats using server totals
  const totalExpenses = paginationMetadata?.total || 0;
  // Note: totalAmount and todaysAmount removed as they would be misleading from current page only
  // Consider adding /api/expenses/stats endpoint for accurate aggregates with same filters
  const totalCategories = categories.length;

  if (expensesLoading || categoriesLoading) {
    return (
      <AppLayout>
        <div className="flex-1 p-3 sm:p-4 lg:p-5">
          <div className="space-y-4 sm:space-y-5">
            {/* Header skeleton */}
            <Skeleton className="h-8 w-64" />
            
            {/* Summary cards skeleton */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {[1, 2, 3, 4].map((i) => (
                <SkeletonCard key={i} variant="stat" />
              ))}
            </div>
            
            {/* Table skeleton */}
            <SkeletonTable rows={10} columns={5} showHeader={true} />
          </div>
        </div>
      </AppLayout>
    );
  }

  if (isError || categoriesError) {
    return (
      <AppLayout>
        <div className="flex-1 p-3 sm:p-4 lg:p-5">
          <div className="text-center py-12">
            <h2 className="text-xl sm:text-2xl font-bold text-destructive mb-4">Error Loading Expenses</h2>
            <p className="text-muted-foreground mb-6">
              {isError && error instanceof Error ? error.message : 
               categoriesError && categoriesErrorMessage instanceof Error ? categoriesErrorMessage.message :
               "Failed to load expenses. Please try again."}
            </p>
            <Button onClick={() => window.location.reload()}>
              Retry
            </Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <>
    <AppLayout>
      <div className="flex-1 flex flex-col">
        {/* Header */}
        <header className="bg-card border-b border-border px-4 py-2">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xl sm:text-2xl font-semibold text-foreground">Expense Management</h2>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Track business expenses and manage categories
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              <Button variant="outline" onClick={handleCreateCategory} data-testid="button-add-category">
                <Tag className="h-4 w-4 mr-2" />
                Add Category
              </Button>
              <Button onClick={() => setExpenseDialogOpen(true)} data-testid="button-add-expense">
                <Plus className="h-4 w-4 mr-2" />
                Add Expense
              </Button>
            </div>
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-auto p-3 sm:p-4 space-y-4 sm:space-y-5">

          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 gap-3 sm:gap-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Total Expenses</CardTitle>
                <Receipt className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-xl sm:text-2xl font-bold">{totalExpenses}</div>
                <p className="text-[10px] sm:text-xs text-muted-foreground">All time</p>
              </CardContent>
            </Card>
            
            {/* Amount aggregates removed - would be misleading from current page only */}
            {/* Consider adding /api/expenses/stats endpoint for accurate totals with same filters */}

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Categories</CardTitle>
                <Tag className="h-4 w-4 text-green-600" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-green-600">{totalCategories}</div>
                <p className="text-xs text-muted-foreground">Expense categories</p>
              </CardContent>
            </Card>
          </div>

          {/* Main Content Tabs */}
          <Tabs defaultValue="expenses" className="space-y-4">
            <TabsList>
              <TabsTrigger value="expenses">Expenses</TabsTrigger>
              <TabsTrigger value="categories">Categories</TabsTrigger>
            </TabsList>

            <TabsContent value="expenses" className="space-y-4">
              <Card>
                <CardHeader>
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <CardTitle>Expenses</CardTitle>
                    </div>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <div className="relative flex-1 max-w-sm">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                          placeholder="Search expenses by description..."
                          value={searchInput}
                          onChange={handleSearchInputChange}
                          className="pl-8"
                          data-testid="input-search-expenses"
                        />
                      </div>
                      <Select value={selectedCategory} onValueChange={handleCategoryFilterChange}>
                        <SelectTrigger className="w-full sm:w-40" data-testid="select-category-filter">
                          <SelectValue placeholder="All Categories" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Categories</SelectItem>
                          {categories.map((category: any) => (
                            <SelectItem key={category.id} value={category.id}>
                              {category.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select value={selectedPaymentMode} onValueChange={handlePaymentModeFilterChange}>
                        <SelectTrigger className="w-full sm:w-40" data-testid="select-payment-mode-filter">
                          <SelectValue placeholder="All Payment Modes" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Payment Modes</SelectItem>
                          <SelectItem value="Cash">Cash</SelectItem>
                          <SelectItem value="Bank">Bank</SelectItem>
                          <SelectItem value="UPI">UPI</SelectItem>
                          <SelectItem value="Card">Card</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <DataTable
                    data={expenses}
                    columns={expenseColumns}
                    paginationMetadata={paginationMetadata}
                    onPageChange={handlePageChange}
                    onPageSizeChange={handlePageSizeChange}
                    onSearchChange={handleSearchChange}
                    onSortChange={handleSortChange}
                    isLoading={expensesFetching}
                    enableRowSelection={true}
                    rowKey="id"
                    emptyStateIcon={Receipt}
                    emptyStateTitle="No expenses yet"
                    onEmptyAction={() => setExpenseDialogOpen(true)}
                    emptyActionLabel="Add Expense"
                    searchTerm={searchInput}
                    hasActiveFilters={selectedCategory !== 'all' || selectedPaymentMode !== 'all'}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="categories" className="space-y-4">
              <Card>
                <CardHeader>
                  <div className="flex justify-between items-center">
                    <CardTitle>Expense Categories</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  <DataTable
                    data={categories}
                    columns={categoryColumns}
                    isLoading={categoriesFetching}
                    enableRowSelection={true}
                    rowKey="id"
                    emptyStateIcon={Tag}
                    emptyStateTitle="No categories yet"
                    onEmptyAction={handleCreateCategory}
                    emptyActionLabel="Add Category"
                    searchTerm=""
                    hasActiveFilters={false}
                  />
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </main>
    </div>

    {/* Add Expense Dialog */}
      <ExpenseFormModal
        open={expenseDialogOpen}
        onOpenChange={setExpenseDialogOpen}
        editingExpense={editingExpense}
        onClose={() => setEditingExpense(null)}
      />

      {/* Add/Edit Category Dialog */}
      <Dialog open={categoryDialogOpen} onOpenChange={setCategoryDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingCategory ? "Edit Category" : "Add New Category"}
            </DialogTitle>
          </DialogHeader>
          
          <Form {...categoryForm}>
            <form onSubmit={categoryForm.handleSubmit(onSubmitCategory)} className="space-y-4">
              <FormField
                control={categoryForm.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Name *</FormLabel>
                    <FormControl>
                      <Input placeholder="Enter category name" {...field} data-testid="input-category-name" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <FormField
                control={categoryForm.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Description</FormLabel>
                    <FormControl>
                      <Textarea placeholder="Category description..." {...field} data-testid="input-category-description" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex justify-end space-x-2 pt-4">
                <Button type="button" variant="outline" onClick={() => setCategoryDialogOpen(false)} data-testid="button-category-cancel">
                  Cancel
                </Button>
                <Button 
                  type="submit" 
                  disabled={createCategoryMutation.isPending || updateCategoryMutation.isPending}
                  data-testid="button-category-submit"
                >
                  {createCategoryMutation.isPending || updateCategoryMutation.isPending
                    ? "Saving..." 
                    : editingCategory 
                    ? "Update Category" 
                    : "Create Category"
                  }
                </Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
      
      <ConfirmationDialog
        open={deleteCategoryConfirm.open}
        onOpenChange={(open) => !open && setDeleteCategoryConfirm({ open: false, categoryId: "", categoryName: "" })}
        title="Delete Category"
        description={`Are you sure you want to delete "${deleteCategoryConfirm.categoryName}"? This action cannot be undone.`}
        variant="destructive"
        onConfirm={confirmDeleteCategory}
        isLoading={deleteCategoryMutation.isPending}
      />

      <ConfirmationDialog
        open={deleteExpenseConfirm.open}
        onOpenChange={(open) => !open && setDeleteExpenseConfirm({ open: false, expenseId: "", expenseDescription: "" })}
        title="Delete Expense"
        description={`Are you sure you want to delete expense "${deleteExpenseConfirm.expenseDescription}"? This action cannot be undone and will update your cashbook/bankbook balances.`}
        variant="destructive"
        onConfirm={confirmDeleteExpense}
        isLoading={deleteExpenseMutation.isPending}
      />
    </AppLayout>
    </>
  );
}