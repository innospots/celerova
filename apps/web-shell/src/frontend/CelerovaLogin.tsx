"use client";

import { Login, type LoginProps } from "@pactor-app/blocks";
import { Button, Field, Form, Input } from "@pactor-app/ui/components";
import { useEffect, useRef, useState } from "react";

/**
 * 宿主登录组件（在 PactorShellHost 覆盖内置 Login）：
 * - 默认填入演示账号 admin / admin123；
 * - 提交期间展示按钮 loading 并禁用重复提交，失败（errorVisible）时恢复；
 * - 复用 Pactor Login 的品牌布局与内联错误提示。
 */
export function CelerovaLogin(props: LoginProps) {
  const {
    onSubmit,
    errorVisible,
    submitText,
    usernameLabel,
    usernamePlaceholder,
    passwordLabel,
    passwordPlaceholder,
    children,
  } = props;
  const [submitting, setSubmitting] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (errorVisible) setSubmitting(false);
  }, [errorVisible]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const content = children ?? (
    <Form
      name="login"
      className="flex flex-col gap-2"
      initialValues={{ username: "admin", password: "admin123" }}
      onSubmit={(values) => {
        if (submitting) return;
        setSubmitting(true);
        onSubmit?.(values);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setSubmitting(false), 15_000);
      }}
    >
      <Field label={usernameLabel ?? "用户名"} required>
        <Input
          name="username"
          size="large"
          placeholder={usernamePlaceholder ?? "请输入用户名"}
          rules={[{ required: true, message: "请输入用户名" }]}
        />
      </Field>
      <Field label={passwordLabel ?? "密码"} required>
        <Input
          name="password"
          type="password"
          size="large"
          placeholder={passwordPlaceholder ?? "请输入密码"}
          rules={[{ required: true, message: "请输入密码" }]}
        />
      </Field>
      <Field>
        <Button
          submit
          variant="primary"
          size="large"
          loading={submitting}
          disabled={submitting}
          text={submitting ? "登录中…" : (submitText ?? "登录")}
          className="mt-2 w-full"
        />
      </Field>
    </Form>
  );

  return <Login {...props}>{content}</Login>;
}
