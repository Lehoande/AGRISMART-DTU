import { notFound } from "next/navigation";
import { PublicShop } from "@/screens/public/shop";

export default async function ShopPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) notFound();
  return <PublicShop sellerId={Number(id)} />;
}
