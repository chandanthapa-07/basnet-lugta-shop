import { NextRequest, NextResponse } from "next/server";
import Database from "better-sqlite3";
import { readFileSync } from "fs";
import { verifyToken, getTokenFromRequest } from "@/app/lib/auth";

function loadEnvFile(filePath: string): void {
  try {
    const envFile = readFileSync(filePath, "utf-8");
    for (const line of envFile.split("\n")) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith("#")) {
        const eqIndex = trimmed.indexOf("=");
        if (eqIndex > 0) {
          const key = trimmed.slice(0, eqIndex).trim();
          const value = trimmed.slice(eqIndex + 1).trim();
          if (key && process.env[key] === undefined) {
            process.env[key] = value;
          }
        }
      }
    }
  } catch {
    // .env.local may not exist
  }
}

loadEnvFile(".env.local");

const DB_PATH = process.env.DATABASE_URL?.replace(/^file:/, "") || "./dev.db";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const token = getTokenFromRequest(req);
  if (!token) {
    return NextResponse.json({ error: "Customer authentication required" }, { status: 401 });
  }

  const payload = verifyToken(token);
  if (!payload || payload.role !== "customer") {
    return NextResponse.json({ error: "Customer authentication required" }, { status: 401 });
  }

  const { id } = await params;

  const db = new Database(DB_PATH);
  db.pragma("busy_timeout = 5000");

  try {
    const customerRow = db
      .prepare(`SELECT id FROM customers WHERE email = ?`)
      .get(payload.email) as { id: number } | undefined;

    if (!customerRow) {
      return NextResponse.json({ error: "Customer not found" }, { status: 404 });
    }

    const order = db
      .prepare(`
        SELECT id, order_number, subtotal, status, payment_status, payment_method,
               shipping_name, shipping_phone, shipping_district, shipping_email,
               shipping_address, shipping_landmark, shipping_note, created_at, updated_at
        FROM orders
        WHERE id = ? AND customer_id = ?
      `)
      .get(id, customerRow.id) as {
        id: number;
        order_number: string;
        subtotal: number;
        status: string;
        payment_status: string;
        payment_method: string;
        shipping_name: string;
        shipping_phone: string;
        shipping_district: string;
        shipping_email: string;
        shipping_address: string;
        shipping_landmark: string;
        shipping_note: string;
        created_at: string;
        updated_at: string;
      } | undefined;

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    const items = db
      .prepare(`SELECT id, product_id, name, price, quantity, image FROM orders_items WHERE _order = ?`)
      .all(id);

    return NextResponse.json({
      id: order.id,
      orderNumber: order.order_number,
      subtotal: order.subtotal,
      shipping: 150,
      total: order.subtotal + 150,
      status: order.status,
      paymentStatus: order.payment_status,
      paymentMethod: order.payment_method,
      shippingName: order.shipping_name,
      shippingPhone: order.shipping_phone,
      shippingDistrict: order.shipping_district,
      shippingEmail: order.shipping_email,
      shippingAddress: order.shipping_address,
      shippingLandmark: order.shipping_landmark,
      shippingNote: order.shipping_note,
      createdAt: order.created_at,
      updatedAt: order.updated_at,
      items: items.map((item: unknown) => ({
        id: (item as Record<string, unknown>).id,
        productId: (item as Record<string, unknown>).product_id,
        name: (item as Record<string, unknown>).name,
        price: (item as Record<string, unknown>).price,
        quantity: (item as Record<string, unknown>).quantity,
        image: (item as Record<string, unknown>).image,
      })),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to fetch order";
    return NextResponse.json({ error: message }, { status: 500 });
  } finally {
    db.close();
  }
}
