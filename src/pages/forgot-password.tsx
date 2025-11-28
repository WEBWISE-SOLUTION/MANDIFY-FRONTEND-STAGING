import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { authService } from "@/lib/auth";
import { useTenantSlug } from "@/contexts/tenant-slug-context";
import { Apple, ArrowLeft, CheckCircle } from "lucide-react";
import { 
  requestPasswordResetSchema, 
  verifyOtpSchema, 
  resetPasswordSchema 
} from "../../shared/schema";
import { z } from "zod";

type RequestPasswordResetForm = z.infer<typeof requestPasswordResetSchema>;
type VerifyOtpForm = z.infer<typeof verifyOtpSchema>;
type ResetPasswordForm = z.infer<typeof resetPasswordSchema> & { confirmPassword: string };

export default function ForgotPassword() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { slug } = useTenantSlug();

  // State management
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [loading, setLoading] = useState(false);
  const [otpExpiresAt, setOtpExpiresAt] = useState<string | null>(null);
  const [attemptsRemaining, setAttemptsRemaining] = useState<number>(5);
  const [timeRemaining, setTimeRemaining] = useState<number>(0);

  // Store phone and username across steps
  const [phoneData, setPhoneData] = useState({ phone: "", username: "" });

  // React Hook Form instances for each step
  const step1Form = useForm<RequestPasswordResetForm>({
    resolver: zodResolver(requestPasswordResetSchema),
    defaultValues: {
      phone: "",
      username: "",
    },
  });

  const step2Form = useForm<VerifyOtpForm>({
    resolver: zodResolver(verifyOtpSchema),
    defaultValues: {
      phone: "",
      username: "",
      otp: "",
    },
  });

  const step3Form = useForm<ResetPasswordForm>({
    resolver: zodResolver(resetPasswordSchema.extend({
      confirmPassword: z.string().min(1, "Please confirm your password"),
    }).refine((data) => data.newPassword === data.confirmPassword, {
      message: "Passwords do not match",
      path: ["confirmPassword"],
    })),
    defaultValues: {
      phone: "",
      username: "",
      otp: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  // OTP expiry countdown timer
  useEffect(() => {
    if (!otpExpiresAt) return;

    const interval = setInterval(() => {
      const now = new Date().getTime();
      const expiryTime = new Date(otpExpiresAt).getTime();
      const diff = Math.floor((expiryTime - now) / 1000);

      if (diff <= 0) {
        setTimeRemaining(0);
        clearInterval(interval);
      } else {
        setTimeRemaining(diff);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [otpExpiresAt]);

  // Format time remaining as MM:SS
  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  // Step 1: Request OTP
  const handleRequestOtp = async (data: RequestPasswordResetForm) => {
    setLoading(true);
    try {
      const response = await authService.requestPasswordReset(
        data.phone,
        data.username
      );

      setOtpExpiresAt(response.expiresAt.toString());
      setAttemptsRemaining(response.attemptsRemaining);
      setPhoneData({ phone: data.phone, username: data.username });

      // Pre-fill step 2 form
      step2Form.setValue("phone", data.phone);
      step2Form.setValue("username", data.username);

      toast({
        title: "OTP Sent",
        description: response.message || "OTP sent successfully to your phone",
      });

      setStep(2);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Failed to Send OTP",
        description: error.message || "Could not send OTP. Please try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  // Step 2: Verify OTP (with backend call for better UX)
  const handleVerifyOtp = async (data: VerifyOtpForm) => {
    setLoading(true);
    try {
      await authService.verifyOtp(data.phone, data.username, data.otp);

      // Pre-fill step 3 form
      step3Form.setValue("phone", data.phone);
      step3Form.setValue("username", data.username);
      step3Form.setValue("otp", data.otp);

      toast({
        title: "OTP Verified",
        description: "OTP verified successfully",
      });

      setStep(3);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Verification Failed",
        description: error.message || "Invalid OTP. Please try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  // Resend OTP
  const handleResendOtp = async () => {
    if (attemptsRemaining <= 0) {
      toast({
        variant: "destructive",
        title: "Attempts Exhausted",
        description: "You have exhausted all OTP attempts. Please try again later.",
      });
      return;
    }

    setLoading(true);
    try {
      const response = await authService.requestPasswordReset(
        phoneData.phone,
        phoneData.username
      );

      setOtpExpiresAt(response.expiresAt.toString());
      setAttemptsRemaining(response.attemptsRemaining);
      step2Form.setValue("otp", "");

      toast({
        title: "OTP Resent",
        description: "A new OTP has been sent to your phone",
      });
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Failed to Resend OTP",
        description: error.message || "Could not resend OTP. Please try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  // Step 3: Reset Password
  const handleResetPassword = async (data: ResetPasswordForm) => {
    setLoading(true);
    try {
      const response = await authService.resetPassword(
        data.phone,
        data.username,
        data.otp,
        data.newPassword
      );

      toast({
        title: "Password Reset Successful",
        description: "Your password has been reset. Please login with your new password.",
      });

      // Navigate to login after 2 seconds
      setTimeout(() => {
        navigate(`/${slug}/login`);
      }, 2000);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Password Reset Failed",
        description: error.message || "Could not reset password. Please try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  // Get page title and description based on step
  const getPageContent = () => {
    switch (step) {
      case 1:
        return {
          title: "Forgot Password",
          description: "Enter your phone number and username to receive an OTP",
          stepIndicator: "Step 1 of 3",
        };
      case 2:
        return {
          title: "Verify OTP",
          description: "Enter the 4-digit OTP sent to your phone",
          stepIndicator: "Step 2 of 3",
        };
      case 3:
        return {
          title: "Reset Password",
          description: "Enter your new password",
          stepIndicator: "Step 3 of 3",
        };
    }
  };

  const { title, description, stepIndicator } = getPageContent();

  // Mask phone number for display
  const getMaskedPhone = () => {
    if (phoneData.phone.length === 10) {
      return `+91******${phoneData.phone.slice(-4)}`;
    }
    return phoneData.phone;
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 p-4">
      <Card className="w-full max-w-md shadow-lg">
        <CardHeader className="space-y-2">
          <div className="flex items-center justify-between">
            <Apple className="h-8 w-8 text-primary" />
            <span className="text-sm text-muted-foreground">{stepIndicator}</span>
          </div>
          <CardTitle className="text-2xl font-bold">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>

        <CardContent>
          {/* Step 1: Phone and Username Entry */}
          {step === 1 && (
            <form onSubmit={step1Form.handleSubmit(handleRequestOtp)} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="phone">Phone Number</Label>
                <Input
                  id="phone"
                  type="tel"
                  placeholder="Enter 10-digit phone number"
                  maxLength={10}
                  {...step1Form.register("phone")}
                  disabled={loading}
                  onChange={(e) => {
                    const value = e.target.value.replace(/\D/g, "");
                    step1Form.setValue("phone", value);
                  }}
                  aria-invalid={!!step1Form.formState.errors.phone}
                  aria-describedby={step1Form.formState.errors.phone ? "phone-error" : undefined}
                />
                {step1Form.formState.errors.phone && (
                  <p id="phone-error" className="text-sm text-destructive">
                    {step1Form.formState.errors.phone.message}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="username">Username</Label>
                <Input
                  id="username"
                  type="text"
                  placeholder="Enter your username"
                  {...step1Form.register("username")}
                  disabled={loading}
                  aria-invalid={!!step1Form.formState.errors.username}
                  aria-describedby={step1Form.formState.errors.username ? "username-error" : undefined}
                />
                {step1Form.formState.errors.username && (
                  <p id="username-error" className="text-sm text-destructive">
                    {step1Form.formState.errors.username.message}
                  </p>
                )}
              </div>

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Sending OTP..." : "Send OTP"}
              </Button>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => navigate(`/${slug}/login`)}
                  className="text-sm text-primary hover:underline"
                >
                  Back to Login
                </button>
              </div>
            </form>
          )}

          {/* Step 2: OTP Verification */}
          {step === 2 && (
            <form onSubmit={step2Form.handleSubmit(handleVerifyOtp)} className="space-y-4">
              <div className="space-y-2 text-center mb-4">
                <p className="text-sm text-muted-foreground">
                  OTP sent to {getMaskedPhone()}
                </p>
                {timeRemaining > 0 ? (
                  <p className="text-sm font-semibold text-primary">
                    Expires in: {formatTime(timeRemaining)}
                  </p>
                ) : (
                  <p className="text-sm text-destructive font-semibold">
                    OTP Expired
                  </p>
                )}
                <p className="text-sm text-muted-foreground">
                  Attempts remaining: {attemptsRemaining}
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="otp">Enter OTP</Label>
                <Input
                  id="otp"
                  type="text"
                  inputMode="numeric"
                  placeholder="Enter 4-digit OTP"
                  maxLength={4}
                  {...step2Form.register("otp")}
                  disabled={loading}
                  autoFocus
                  onChange={(e) => {
                    const value = e.target.value.replace(/\D/g, "");
                    step2Form.setValue("otp", value);
                  }}
                  aria-invalid={!!step2Form.formState.errors.otp}
                  aria-describedby={step2Form.formState.errors.otp ? "otp-error" : undefined}
                />
                {step2Form.formState.errors.otp && (
                  <p id="otp-error" className="text-sm text-destructive">
                    {step2Form.formState.errors.otp.message}
                  </p>
                )}
              </div>

              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep(1)}
                  disabled={loading}
                  className="flex-1"
                >
                  <ArrowLeft className="h-4 w-4 mr-2" />
                  Back
                </Button>
                <Button
                  type="submit"
                  className="flex-1"
                  disabled={loading}
                >
                  Verify & Continue
                </Button>
              </div>

              <div className="text-center">
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={loading || attemptsRemaining <= 0 || timeRemaining > 240}
                  className="text-sm text-primary hover:underline disabled:text-muted-foreground disabled:no-underline disabled:cursor-not-allowed"
                >
                  Resend OTP
                </button>
              </div>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => navigate(`/${slug}/login`)}
                  className="text-sm text-primary hover:underline"
                >
                  Back to Login
                </button>
              </div>
            </form>
          )}

          {/* Step 3: Reset Password */}
          {step === 3 && (
            <form onSubmit={step3Form.handleSubmit(handleResetPassword)} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="newPassword">New Password</Label>
                <Input
                  id="newPassword"
                  type="password"
                  placeholder="Enter new password (min 6 characters)"
                  {...step3Form.register("newPassword")}
                  disabled={loading}
                  autoFocus
                  aria-invalid={!!step3Form.formState.errors.newPassword}
                  aria-describedby={
                    step3Form.formState.errors.newPassword ? "newPassword-error" : undefined
                  }
                />
                {step3Form.formState.errors.newPassword && (
                  <p id="newPassword-error" className="text-sm text-destructive">
                    {step3Form.formState.errors.newPassword.message}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirmPassword">Confirm Password</Label>
                <Input
                  id="confirmPassword"
                  type="password"
                  placeholder="Confirm new password"
                  {...step3Form.register("confirmPassword")}
                  disabled={loading}
                  aria-invalid={!!step3Form.formState.errors.confirmPassword}
                  aria-describedby={
                    step3Form.formState.errors.confirmPassword ? "confirmPassword-error" : undefined
                  }
                />
                {step3Form.formState.errors.confirmPassword && (
                  <p
                    id="confirmPassword-error"
                    className="text-sm text-destructive"
                  >
                    {step3Form.formState.errors.confirmPassword.message}
                  </p>
                )}
              </div>

              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep(2)}
                  disabled={loading}
                  className="flex-1"
                >
                  <ArrowLeft className="h-4 w-4 mr-2" />
                  Back
                </Button>
                <Button type="submit" className="flex-1" disabled={loading}>
                  {loading ? "Resetting..." : "Reset Password"}
                  {!loading && <CheckCircle className="h-4 w-4 ml-2" />}
                </Button>
              </div>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => navigate(`/${slug}/login`)}
                  className="text-sm text-primary hover:underline"
                >
                  Back to Login
                </button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
