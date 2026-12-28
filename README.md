# Ecomindore

Marketplace with separate buyer and seller accounts, and seller-services website with client accounts, Razorpay checkout, seller tools, call booking, order tracking and admin panel.

## Deploy on Render
1. Create a GitHub repository and upload these files (render.yaml must be at the top level).
2. Create a Postgres database (Render Postgres, or any provider such as Neon). Render's free database expires 30 days after creation, so use a paid or external one for real data.
3. In Render choose New > Blueprint and select the repository.
4. Fill in the variables below, then deploy. The admin panel is at /admin.

| Variable | Purpose |
|---|---|
| ADMIN_PASSWORD | Required. Use a long, unique password |
| DATABASE_URL | Required for live use. Without it, data is lost on restart |
| CONTACT_PHONE, CONTACT_EMAIL, ADDRESS | Shown on the site |
| WHATSAPP_NUMBER | With country code, e.g. 91XXXXXXXXXX |
| RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET | Optional online payment |
| RAZORPAY_WEBHOOK_SECRET | Webhook URL /api/razorpay/webhook, event payment.captured |
| COMMISSION_PERCENT | Kept from seller sales. Default 10 |
| SHIPPING_FEE, FREE_SHIPPING_ABOVE | Default 60 and 999 (rupees) |
| BREVO_API_KEY, MAIL_FROM | Remind-me emails. MAIL_FROM must be a sender verified in Brevo |
| MSG91_AUTH_KEY, MSG91_TEMPLATE_ID | Remind-me SMS. DLT-approved template with variables VAR1 (product) and VAR2 (link) |
| SITE_URL | Your domain, used in reminder links. Defaults to the Render address |
| GRIEVANCE_OFFICER | Name and contact shown on the policy page |
| DATA_FILE | Instead of DATABASE_URL: a file path on a paid Render persistent disk |
| GST_RATE | Default 18. Set 0 if not GST-registered |

Free web services sleep after 15 minutes idle; the first visit afterwards takes about a minute.

## Payments (Razorpay)
1. Create a Razorpay business account and complete KYC and website verification.
2. Add the test keys first and make a test purchase. Then switch to live keys.
3. In the Razorpay dashboard enable UPI, cards and netbanking, and add the webhook.
Money is settled by Razorpay to the bank account you give it. Refunds are made from the Razorpay dashboard.

## Shop
Add products in /admin: name, price (including GST), stock, photo and optional Amazon, Flipkart or Meesho links.
Purchases through those links happen on the marketplace, not on this site.

## Buyers and sellers
- /buyer: orders, bought items, not yet shipped, cancellations and returns, wishlist, reviews, profile.
- /seller: dashboard, orders to ship, sold orders, returns, listings, add product, profile.
- New and edited seller listings wait for approval in /admin. Stock-only changes do not.
- Buyers pay Ecomindore. Pay sellers yourself, then click "Mark paid" in /admin.
- Cancellations and returns do not refund automatically. Refund in the Razorpay dashboard.

## Shop front
- The home page fills itself from your products. It shows no products until you or approved sellers add them.
- Banners: add in the catalog editor in /admin (image must be an https link).
- Deals: give a product a lower deal price and an end date. The badge and price end after that date.
- Coupons appear on the Coupons page only when "show" is true.
- "Sponsored" appears for products you tick as featured.
- Photo search compares colour and layout, not objects. It works with uploaded product photos, not external image links.
- Voice search appears only in browsers that support it.

## Categories and stores
- Categories: Fashion, Mobiles, Electronics, Beauty, Home, Appliances, Furniture, Grocery, Toys, Books, Sports, Other.
- Express shows products ticked "Express delivery in Indore". Arrange the delivery yourself.
- Value 365 shows products priced at Rs 365 or less.
- Home page collection: tick products in /admin, and set "collectionTitle" in the catalog editor (change it after New Year).

## Before launch
- In /admin, replace the sample plans and prices, then set "pricesConfirmed": true. Online payment stays off until then.
- Review the terms, privacy and refund text in public/policies.html.
- Test payment with Razorpay test keys first. The live Razorpay flow has not been tested.
- There is no automatic email or SMS. Check /admin for new orders, enquiries and calls.
- Email addresses are not verified and there is no self-service password reset.
- Seller payouts are not automated, and you should verify sellers yourself before approving listings.
- Get tax advice on GST invoices, and on TCS before selling other sellers' goods.

## Run locally
    npm install
    ADMIN_PASSWORD=yourpassword npm start
    npm test
