import { act, render, screen } from "@testing-library/react";
import { StrictMode, useEffect } from "react";
import { describe, expect, it } from "vitest";

import { Form } from "./form";
import { Input } from "./input";
import { Switch } from "./controls";

describe("Form initialValues seeding", () => {
  it("preserves values set before a delayed mount while seeding unset defaults", () => {
    let formRef:
      | ReturnType<typeof Form.useForm<{ name: string; enabled: boolean }>>[0]
      | null = null;

    function Harness({ mounted }: { mounted: boolean }) {
      const [form] = Form.useForm<{ name: string; enabled: boolean }>();
      formRef = form;
      useEffect(() => {
        form.setFieldsValue({ name: "Digest" });
      }, [form]);
      if (!mounted) return null;
      return (
        <Form form={form} initialValues={{ name: "", enabled: true }}>
          <Form.Item name="name" label="Name">
            <Input />
          </Form.Item>
          <Form.Item name="enabled" label="Enabled" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Form>
      );
    }

    const { rerender } = render(<Harness mounted={false} />);
    rerender(<Harness mounted />);

    expect(screen.getByDisplayValue("Digest")).toBeInTheDocument();
    expect(formRef!.getFieldValue("enabled")).toBe(true);

    act(() => {
      formRef!.resetFields();
    });
    expect(formRef!.getFieldValue("name")).toBe("");
    expect(formRef!.getFieldValue("enabled")).toBe(true);
  });

  it("keeps the preferred DOM id without self-colliding under StrictMode", () => {
    render(
      <StrictMode>
        <Form>
          <Form.Item name="alpha" label="Alpha">
            <Input />
          </Form.Item>
          <Form.Item name="alpha" label="Alpha duplicate">
            <Input />
          </Form.Item>
        </Form>
      </StrictMode>,
    );

    const inputs = screen.getAllByRole("textbox");
    expect(inputs).toHaveLength(2);
    expect(inputs[0]).toHaveAttribute("id", "alpha");
    expect(inputs[1].getAttribute("id")).not.toBe("alpha");
    expect(inputs[1].getAttribute("id")).toBeTruthy();
  });
});
