"""Authoritative multi-category menu, raw-material stock, and BOM recipe catalog for Frankie Station."""

IMAGE_SLUG_BY_NAME = {
    'Classic Veg Aloo Frankie': 'classic-veg-aloo.jpg',
    'Schezwan Paneer Frankie': 'schezwan-paneer.jpg',
    'Cheese Mayo Veg Frankie': 'cheese-mayo-veg.jpg',
    'Tandoori Aloo Tikki Frankie': 'tandoori-aloo-tikki.jpg',
    'Classic Chesse Overload Frankie': 'cheese-overload.jpg',
    'Franki Station Special': 'station-special.jpg',
    'Frankie Station Sp.': 'station-special.jpg',
    'Classic Veg Frankie': 'classic-veg.jpg',
}

LEGACY_DESCRIPTIONS = {
    'Classic Veg Aloo Frankie': 'Butter-toasted roti filled with spiced potato masala, crunchy cabbage & onions, tangy mint chutney & eggless garlic mayo.',
    'Schezwan Paneer Frankie': 'Soft malai paneer cubes tossed in fiery Schezwan sauce with crisp shredded veggies, fresh mint chutney & toasted butter wrap.',
    'Cheese Mayo Veg Frankie': 'Creamy eggless garlic mayo and melted grated cheese layered generously over spiced aloo masala and crunchy slaw.',
    'Tandoori Aloo Tikki Frankie': 'Smoky aloo tikki masala paired with spicy Schezwan kick, cooling mint coriander chutney, creamy mayo & toasted wrap.',
    'Classic Chesse Overload Frankie': 'Pure melted cheese heaven wrapped with crunchy cabbage, red onions and our signature tangy street-style masala.',
    'Franki Station Special': 'Our #1 bestseller! Grilled malai paneer cubes + loaded melted cheese, crunchy slaw and extra signature Frankie masala.',
    'Classic Veg Frankie': 'Traditional Mumbai-style potato masala roll seasoned with signature Frankie spice mix and rich salted butter.',
}

LEGACY_BESTSELLERS = {
    'Classic Veg Aloo Frankie',
    'Schezwan Paneer Frankie',
    'Franki Station Special',
}

# Tuple: (name, category, unit, current_stock, target_stock, min_alert, cost_per_unit, supplier)
EXTENDED_INGREDIENTS = [
    ('Tortilla Wrap (Large)', 'Tortilla & Breads', 'pcs', 120, 150, 25, 6.50, 'Shree Bakery'),
    ('Frozen French Fries', 'Fries & Patties', 'g', 8000, 10000, 1500, 0.18, 'McCain Wholesale'),
    ('Burger Buns (Sesame)', 'Tortilla & Breads', 'pcs', 90, 120, 20, 5.00, 'Shree Bakery'),
    ('Crispy Veggie Burger Patty', 'Fries & Patties', 'pcs', 85, 120, 20, 16.00, 'McCain Wholesale'),
    ('Cheddar Cheese Slices', 'Dairy & Cheese', 'pcs', 140, 200, 30, 8.50, 'Amul Dairy Depot'),
    ('Sweet Corn & Bell Peppers', 'Veggies & Produce', 'g', 3200, 5000, 600, 0.14, 'Local Mandi'),
    ('Fresh Lettuce & Tomato', 'Veggies & Produce', 'g', 2400, 3500, 500, 0.10, 'Local Mandi'),
    ('Peri Peri Seasoning', 'Spices & Butter', 'g', 900, 1200, 150, 0.65, 'Spice Bazaar'),
    ('Pizza & Mexicana Sauce', 'Sauces & Chutneys', 'kg', 1.8, 2.5, 0.3, 260.0, 'Metro Wholesale'),
    ('Smoky BBQ & Chipotle Sauce', 'Sauces & Chutneys', 'kg', 1.6, 2.5, 0.3, 275.0, 'Metro Wholesale'),
    ('Creamy Liquid Cheese Sauce', 'Dairy & Cheese', 'ml', 2200, 3000, 400, 0.45, 'Amul Dairy Depot'),
    ('Jalapenos & Herbs Mix', 'Veggies & Produce', 'g', 850, 1200, 150, 0.55, 'Metro Wholesale'),
]


def _dedupe_bom(rows):
    merged = {}
    order = []
    for ing_name, qty in rows:
        if ing_name not in merged:
            merged[ing_name] = float(qty)
            order.append(ing_name)
        else:
            merged[ing_name] = round(max(merged[ing_name], float(qty)), 4)
    return [(k, merged[k]) for k in order]


def _f(name, cat, price, bom, desc, img='classic-veg-aloo.jpg', spice='Medium', mins=10, best=False):
    return {
        'name': name,
        'category': cat,
        'selling_price': price,
        'bom': _dedupe_bom(bom),
        'description': desc,
        'image_slug': img,
        'spice_tag': spice,
        'prep_minutes': mins,
        'is_bestseller': best,
    }


def _bom_frankie_paneer(sauce=('Spicy Schezwan Sauce', 0.025), extra_ing=None, cheese=28, masala=5):
    rows = [
        ('Frankie Roti / Wrap', 1),
        ('Malai Paneer Cubes', 65),
        ('Processed Cheese (Grated)', cheese),
        ('Shredded Cabbage & Onion', 40),
        ('Mint Coriander Chutney', 0.02),
        ('Signature Frankie Masala', masala),
        ('Salted Butter', 5),
    ]
    if sauce:
        rows.append(sauce)
    if extra_ing:
        rows.extend(extra_ing)
    return rows


def _bom_frankie_veg(sauce=('Eggless Garlic Mayo', 0.02), extra_ing=None, cheese=0, masala=5):
    rows = [
        ('Frankie Roti / Wrap', 1),
        ('Spiced Aloo Masala', 110),
        ('Shredded Cabbage & Onion', 40),
        ('Mint Coriander Chutney', 0.02),
        ('Signature Frankie Masala', masala),
        ('Salted Butter', 5),
    ]
    if cheese > 0:
        rows.append(('Processed Cheese (Grated)', cheese))
    if sauce:
        rows.append(sauce)
    if extra_ing:
        rows.extend(extra_ing)
    return rows


def _bom_jain(paneer=55, cheese=25, sauce=('Mint Coriander Chutney', 0.025), corn=45):
    rows = [
        ('Frankie Roti / Wrap', 1),
        ('Sweet Corn & Bell Peppers', corn),
        ('Fresh Lettuce & Tomato', 25),
        ('Signature Frankie Masala', 4),
        ('Salted Butter', 5),
    ]
    if paneer > 0:
        rows.append(('Malai Paneer Cubes', paneer))
    if cheese > 0:
        rows.append(('Processed Cheese (Grated)', cheese))
    if sauce:
        rows.append(sauce)
    return rows


def _bom_quesadilla(paneer=60, cheese=40, sauce=('Pizza & Mexicana Sauce', 0.03), extra=None):
    rows = [
        ('Tortilla Wrap (Large)', 1),
        ('Processed Cheese (Grated)', cheese),
        ('Sweet Corn & Bell Peppers', 55),
        ('Jalapenos & Herbs Mix', 15),
        ('Salted Butter', 6),
    ]
    if paneer > 0:
        rows.append(('Malai Paneer Cubes', paneer))
    if sauce:
        rows.append(sauce)
    if extra:
        rows.extend(extra)
    return rows


def _bom_fries(grams=180, cheese_ml=0, spice=('Peri Peri Seasoning', 4), sauce=None, extra=None):
    rows = [
        ('Frozen French Fries', grams),
        ('Salted Butter', 4),
    ]
    if spice:
        rows.append(spice)
    if cheese_ml > 0:
        rows.append(('Creamy Liquid Cheese Sauce', cheese_ml))
    if sauce:
        rows.append(sauce)
    if extra:
        rows.extend(extra)
    return rows


def _bom_burger(cheese_slices=1, sauce=('Eggless Garlic Mayo', 0.02), extra=None):
    rows = [
        ('Burger Buns (Sesame)', 1),
        ('Crispy Veggie Burger Patty', 1),
        ('Fresh Lettuce & Tomato', 35),
        ('Salted Butter', 4),
    ]
    if cheese_slices > 0:
        rows.append(('Cheddar Cheese Slices', cheese_slices))
    if sauce:
        rows.append(sauce)
    if extra:
        rows.extend(extra)
    return rows


# Exact Menu Board Catalog from Frankie Station Official Menu (Prices match menu board verbatim)
MENU_BOARD_ITEMS = [
    # ---- FRANKIES (Menu Board) ----
    _f('Frankie Station Sp.', 'Special', 160, _bom_frankie_paneer(('Smoky BBQ & Chipotle Sauce', 0.025), [('Sweet Corn & Bell Peppers', 30)], cheese=35, masala=6),
       'Signature Frankie Station special loaded with soft paneer cubes, melted cheese, sweet corn, smoky chipotle sauce & house spices.', 'station-special.jpg', 'Medium', 12, True),
    _f('Cheese Chilli Paneer Frankie', 'Paneer & Cheese', 130, _bom_frankie_paneer(('Spicy Schezwan Sauce', 0.025), [('Jalapenos & Herbs Mix', 10)], cheese=25),
       'Fiery green chilli & malai paneer cubes tossed with melted cheese, crunchy cabbage & butter-toasted wrap.', 'schezwan-paneer.jpg', 'Spicy', 10, True),
    _f('Cheesy Mad Mix Frankie', 'Paneer & Cheese', 150, _bom_frankie_paneer(('Eggless Garlic Mayo', 0.025), [('Spiced Aloo Masala', 65), ('Sweet Corn & Bell Peppers', 25)], cheese=35),
       'Best of everything! Aloo masala, malai paneer cubes, loaded melted cheese, corn & creamy garlic mayo.', 'cheese-overload.jpg', 'Medium', 11, False),
    _f('Cheese Chilli Garlic Frankie', 'Paneer & Cheese', 130, _bom_frankie_veg(('Eggless Garlic Mayo', 0.03), [('Spicy Schezwan Sauce', 0.02), ('Jalapenos & Herbs Mix', 10)], cheese=28),
       'Bold roasted garlic mayo fused with spicy chilli notes and gooey grated cheese in a crisp butter roti.', 'cheese-mayo-veg.jpg', 'Spicy', 10, False),
    _f('Mad Mix Frankie', 'Veg', 130, _bom_frankie_veg(('Spicy Schezwan Sauce', 0.02), [('Malai Paneer Cubes', 35), ('Sweet Corn & Bell Peppers', 30)]),
       'Power-packed medley of spiced aloo masala, paneer cubes, sweet corn, zesty sauces & crisp veggies.', 'tandoori-aloo-tikki.jpg', 'Medium', 10, False),
    _f('Cheese Kadai Paneer Frankie', 'Paneer & Cheese', 140, _bom_frankie_paneer(('Pizza & Mexicana Sauce', 0.025), [('Sweet Corn & Bell Peppers', 35)], cheese=26),
       'Rich kadai-spiced paneer tossed with crunchy bell peppers & melted cheese in a flaky toasted wrap.', 'schezwan-paneer.jpg', 'Medium', 11, False),
    _f('Cheese Chilli Mint Frankie', 'Paneer & Cheese', 130, _bom_frankie_veg(('Mint Coriander Chutney', 0.035), [('Jalapenos & Herbs Mix', 12)], cheese=28),
       'Refreshing garden mint chutney spiked with zesty green chillies and melted grated cheese.', 'cheese-mayo-veg.jpg', 'Spicy', 9, False),
    _f('Pizza Punch Frankie', 'Paneer & Cheese', 130, _bom_frankie_veg(('Pizza & Mexicana Sauce', 0.03), [('Sweet Corn & Bell Peppers', 30), ('Jalapenos & Herbs Mix', 10)], cheese=30),
       'Italian herb pizza sauce, sweet corn, bell peppers and gooey melted cheese wrapped hot on the tawa.', 'cheese-overload.jpg', 'Medium', 10, False),
    _f('Paneer Makhani Frankie', 'Paneer & Cheese', 150, _bom_frankie_paneer(('Smoky BBQ & Chipotle Sauce', 0.03), [('Creamy Liquid Cheese Sauce', 18)], cheese=22),
       'Velvety spiced makhani-style paneer roll drizzled with rich butter, creamy sauce & crisp slaw.', 'station-special.jpg', 'Mild', 11, True),
    _f('Asian Spicy Delight Frankie', 'Veg', 150, _bom_frankie_veg(('Spicy Schezwan Sauce', 0.035), [('Sweet Corn & Bell Peppers', 35), ('Malai Paneer Cubes', 30)], cheese=16),
       'Wok-tossed Indo-Asian spiced veggies, crisp peppers, fiery Schezwan drizzle & melted cheese.', 'schezwan-paneer.jpg', 'Spicy', 10, False),
    _f('Spicy Schezwan Frankie', 'Veg', 130, _bom_frankie_veg(('Spicy Schezwan Sauce', 0.035)),
       'Street-style spiced potato masala layered with bold red Schezwan sauce and crunchy onions.', 'tandoori-aloo-tikki.jpg', 'Spicy', 9, False),
    _f('Peri Peri Frankie', 'Veg', 150, _bom_frankie_veg(('Eggless Garlic Mayo', 0.025), [('Peri Peri Seasoning', 5), ('Sweet Corn & Bell Peppers', 25)], cheese=20),
       'Zesty African peri-peri seasoned veggies & potato filling with cooling garlic mayo & cheese.', 'tandoori-aloo-tikki.jpg', 'Spicy', 10, False),
    _f('Cheese Delight Frankie', 'Paneer & Cheese', 130, _bom_frankie_veg(('Eggless Garlic Mayo', 0.025), None, cheese=32),
       'Smooth melted processed cheese generously folded over buttered aloo masala and fresh chutney.', 'cheese-overload.jpg', 'Mild', 9, False),
    _f('Tabasco Delight Frankie', 'Veg', 150, _bom_frankie_veg(('Smoky BBQ & Chipotle Sauce', 0.03), [('Peri Peri Seasoning', 4), ('Jalapenos & Herbs Mix', 12)], cheese=18),
       'Fiery Tabasco & chipotle kick with jalapeno herbs, crisp veggies and toasted butter roti.', 'tandoori-aloo-tikki.jpg', 'Spicy', 10, False),
    _f('Paneer Delight Frankie', 'Paneer & Cheese', 120, _bom_frankie_paneer(('Eggless Garlic Mayo', 0.02), None, cheese=12),
       'Tender pan-tossed malai paneer cubes with cooling mint coriander chutney & house Frankie masala.', 'schezwan-paneer.jpg', 'Mild', 9, False),
    _f('Cheese Chilli Corn Frankie', 'Paneer & Cheese', 130, _bom_frankie_veg(('Eggless Garlic Mayo', 0.02), [('Sweet Corn & Bell Peppers', 45), ('Jalapenos & Herbs Mix', 10)], cheese=28),
       'Sweet golden corn kernels, zesty green chillies & warm melted cheese wrapped in toasted roti.', 'cheese-mayo-veg.jpg', 'Spicy', 10, False),
    _f('Italian Touch Frankie', 'Paneer & Cheese', 140, _bom_frankie_veg(('Pizza & Mexicana Sauce', 0.03), [('Jalapenos & Herbs Mix', 15), ('Sweet Corn & Bell Peppers', 30)], cheese=26),
       'Oregano-herb Italian red sauce, melted cheese & bell pepper crunch in a golden butter wrap.', 'cheese-overload.jpg', 'Mild', 10, False),
    _f('Veggie Delight Frankie', 'Veg', 120, _bom_frankie_veg(('Eggless Garlic Mayo', 0.02), [('Sweet Corn & Bell Peppers', 35), ('Fresh Lettuce & Tomato', 25)]),
       'Loaded fresh garden veggies, sweet corn, spiced aloo & tangy mint chutney in a crisp roti.', 'classic-veg-aloo.jpg', 'Mild', 8, False),
    _f('Cheesy Wizy Frankie', 'Paneer & Cheese', 150, _bom_frankie_paneer(('Creamy Liquid Cheese Sauce', 28), [('Eggless Garlic Mayo', 0.02)], cheese=34),
       'Double-cheese indulgence combining creamy liquid cheese sauce & grated cheese with paneer.', 'cheese-overload.jpg', 'Mild', 10, False),
    _f('Smoky Barbecue Frankie', 'Veg', 130, _bom_frankie_veg(('Smoky BBQ & Chipotle Sauce', 0.03), [('Sweet Corn & Bell Peppers', 25)], cheese=16),
       'Hickory-smoked BBQ sauce glazed over toasted potato masala, crunchy onions and melted cheese.', 'classic-veg.jpg', 'Medium', 9, False),
    _f('Yummy Mint Frankie', 'Veg', 130, _bom_frankie_veg(('Mint Coriander Chutney', 0.04), [('Eggless Garlic Mayo', 0.018)], cheese=15),
       'Extra fresh in-house green mint & coriander chutney balanced with creamy mayo & potato masala.', 'classic-veg-aloo.jpg', 'Medium', 8, False),
    _f('Cheese Corn Frankie', 'Paneer & Cheese', 150, _bom_frankie_veg(('Creamy Liquid Cheese Sauce', 22), [('Sweet Corn & Bell Peppers', 55)], cheese=30),
       'Juicy golden sweet corn bathed in rich melted cheese inside our signature butter-toasted roll.', 'cheese-mayo-veg.jpg', 'Mild', 10, False),
    _f('Burger...ish Frankie', 'Veg', 130, _bom_frankie_veg(('Smoky BBQ & Chipotle Sauce', 0.025), [('Crispy Veggie Burger Patty', 1), ('Cheddar Cheese Slices', 1), ('Fresh Lettuce & Tomato', 25)]),
       'Signature fusion roll packed with a crispy crushed herb veggie patty, burger mayo & cheddar!', 'classic-veg.jpg', 'Medium', 10, False),
    _f('Smoky Tex Mex Frankie', 'Veg', 140, _bom_frankie_veg(('Pizza & Mexicana Sauce', 0.03), [('Sweet Corn & Bell Peppers', 40), ('Jalapenos & Herbs Mix', 12)], cheese=20),
       'Tex-Mex spiced beans/corn veggies, fiery jalapenos, salsa glaze & cheese wrapped hot.', 'tandoori-aloo-tikki.jpg', 'Spicy', 10, False),
    _f('Tandoori Tadka Frankie', 'Veg', 130, _bom_frankie_veg(('Smoky BBQ & Chipotle Sauce', 0.025), [('Spicy Schezwan Sauce', 0.015), ('Peri Peri Seasoning', 3)], cheese=15),
       'Char-roasted tandoori spice tadka infused with smoky sauce, garlic mayo and crunchy slaw.', 'tandoori-aloo-tikki.jpg', 'Medium', 9, False),

    # ---- JAIN FRANKIES (Strictly Zero Onion / Zero Garlic / Zero Potato) ----
    _f('Cheese Chilli Paneer Jain Frankie', 'Jain Frankie', 130, _bom_jain(paneer=65, cheese=26, sauce=('Mint Coriander Chutney', 0.03), corn=45),
       '100% Jain (No Onion, No Garlic, No Potato): spicy paneer cubes, melted cheese & bell peppers in butter wrap.', 'jain-frankie.jpg', 'Spicy', 10, True),
    _f('Mad Mix Jain Frankie', 'Jain Frankie', 130, _bom_jain(paneer=45, cheese=18, sauce=('Mint Coriander Chutney', 0.03), corn=55),
       '100% Jain (No Onion, No Garlic, No Potato): paneer cubes, golden corn, crunchy capsicum & signature spices.', 'jain-frankie.jpg', 'Medium', 10, False),
    _f('Cheesy Mad Mix Jain Frankie', 'Jain Frankie', 150, _bom_jain(paneer=55, cheese=35, sauce=('Creamy Liquid Cheese Sauce', 22), corn=55),
       '100% Jain loaded edition with double melted cheese, paneer cubes, sweet corn & capsicum.', 'jain-frankie.jpg', 'Medium', 11, False),
    _f('Pizza Punch Jain Frankie', 'Jain Frankie', 130, _bom_jain(paneer=25, cheese=28, sauce=('Pizza & Mexicana Sauce', 0.025), corn=45),
       '100% Jain herb tomato pizza flavor with melted mozzarella-style cheese & bell peppers.', 'jain-frankie.jpg', 'Medium', 10, False),
    _f('Cheese Chilli Corn Jain Frankie', 'Jain Frankie', 130, _bom_jain(paneer=0, cheese=28, sauce=('Jalapenos & Herbs Mix', 12), corn=65),
       '100% Jain spicy green chillies, juicy sweet corn kernels and melted cheese in a crisp butter roti.', 'jain-frankie.jpg', 'Spicy', 10, False),
    _f('Paneer Delight Jain Frankie', 'Jain Frankie', 120, _bom_jain(paneer=65, cheese=10, sauce=('Mint Coriander Chutney', 0.025), corn=35),
       '100% Jain soft malai paneer cubes tossed gently in mint coriander chutney & house masala.', 'jain-frankie.jpg', 'Mild', 9, False),
    _f('Cheesy Wizy Jain Frankie', 'Jain Frankie', 150, _bom_jain(paneer=40, cheese=38, sauce=('Creamy Liquid Cheese Sauce', 28), corn=45),
       '100% Jain ultra-creamy liquid & grated cheese wrap with paneer and crunchy capsicum.', 'jain-frankie.jpg', 'Mild', 10, False),
    _f('Corn Delight Jain Frankie', 'Jain Frankie', 130, _bom_jain(paneer=0, cheese=22, sauce=('Mint Coriander Chutney', 0.025), corn=70),
       '100% Jain golden sweet corn, diced bell peppers, tomato & soothing green chutney.', 'jain-frankie.jpg', 'Mild', 9, False),

    # ---- QUESADILLAS ----
    _f('Cheese Chilli Paneer Quesadilla', 'Quesadillas', 210, _bom_quesadilla(paneer=70, cheese=42, sauce=('Spicy Schezwan Sauce', 0.025)),
       'Crisp pan-toasted large tortilla stuffed with spiced paneer cubes, melted cheese, chillies, corn & bell peppers.', 'quesadilla.jpg', 'Spicy', 12, True),
    _f('Cheese Chilli Corns Quesadilla', 'Quesadillas', 210, _bom_quesadilla(paneer=0, cheese=45, sauce=('Spicy Schezwan Sauce', 0.02), extra=[('Sweet Corn & Bell Peppers', 45)]),
       'Loaded golden sweet corn, green chillies & gooey melted cheese grilled to golden crispness.', 'quesadilla.jpg', 'Spicy', 11, False),
    _f('Cheesy Mad Mix Quesadilla', 'Quesadillas', 210, _bom_quesadilla(paneer=55, cheese=44, sauce=('Creamy Liquid Cheese Sauce', 24)),
       'Signature stuffed tortilla bursting with paneer, corn, bell peppers, jalapenos & extra cheese.', 'quesadilla.jpg', 'Medium', 12, False),
    _f('Paneer Makhani Quesadilla', 'Quesadillas', 230, _bom_quesadilla(paneer=75, cheese=42, sauce=('Smoky BBQ & Chipotle Sauce', 0.03), extra=[('Creamy Liquid Cheese Sauce', 20)]),
       'Royal Indian makhani-spiced paneer & melting cheese toasted inside a buttery folded tortilla with salsa dip.', 'quesadilla.jpg', 'Mild', 12, True),
    _f('Pizza Punch Quesadilla', 'Quesadillas', 210, _bom_quesadilla(paneer=30, cheese=45, sauce=('Pizza & Mexicana Sauce', 0.035)),
       'Tangy herb pizza sauce, sweet corn, capsicum & bubbling cheese cut into 4 crispy wedges.', 'quesadilla.jpg', 'Medium', 11, False),
    _f('Pepperazzi Quesadilla', 'Quesadillas', 200, _bom_quesadilla(paneer=0, cheese=40, sauce=('Pizza & Mexicana Sauce', 0.03), extra=[('Sweet Corn & Bell Peppers', 40)]),
       'Tri-color crunchy bell peppers, crushed black pepper, jalapenos & melted cheese in a toasted tortilla.', 'quesadilla.jpg', 'Medium', 11, False),
    _f('Italian Touch Quesadilla', 'Quesadillas', 220, _bom_quesadilla(paneer=35, cheese=44, sauce=('Pizza & Mexicana Sauce', 0.035), extra=[('Eggless Garlic Mayo', 0.02)]),
       'Classic Italian herb seasoning, creamy garlic mayo, peppers & stretchy melted cheese wedges.', 'quesadilla.jpg', 'Mild', 12, False),
    _f('Tabasco Delight Quesadilla', 'Quesadillas', 230, _bom_quesadilla(paneer=55, cheese=42, sauce=('Smoky BBQ & Chipotle Sauce', 0.03), extra=[('Peri Peri Seasoning', 4)]),
       'Bold fiery Tabasco & chipotle heat balanced with gooey melted cheese, jalapenos & paneer.', 'quesadilla.jpg', 'Spicy', 12, False),
    _f('Paneer Delight Quesadilla', 'Quesadillas', 200, _bom_quesadilla(paneer=70, cheese=36, sauce=('Mint Coriander Chutney', 0.025)),
       'Soft marinated paneer cubes, mild spices, bell peppers & melted cheese folded in toasted wrap.', 'quesadilla.jpg', 'Mild', 11, False),
    _f('Cheesy Wizy Quesadilla', 'Quesadillas', 220, _bom_quesadilla(paneer=40, cheese=50, sauce=('Creamy Liquid Cheese Sauce', 30)),
       'Ultimate 2-cheese toasted quesadilla overflowing with liquid cheddar sauce & grated mozzarella.', 'quesadilla.jpg', 'Mild', 12, False),
    _f('Smoky Barbecue Quesadilla', 'Quesadillas', 210, _bom_quesadilla(paneer=50, cheese=40, sauce=('Smoky BBQ & Chipotle Sauce', 0.035)),
       'Sweet & smoky hickory BBQ glaze with grilled paneer, crunchy peppers and bubbling cheese.', 'quesadilla.jpg', 'Medium', 11, False),
    _f('Peri Peri Quesadilla', 'Quesadillas', 220, _bom_quesadilla(paneer=50, cheese=42, sauce=('Eggless Garlic Mayo', 0.025), extra=[('Peri Peri Seasoning', 5)]),
       'Spicy African peri-peri crusted paneer & corn veggies with melted cheese & cooling dip.', 'quesadilla.jpg', 'Spicy', 12, False),
    _f('Asian Spicy Delight Quesadilla', 'Quesadillas', 220, _bom_quesadilla(paneer=55, cheese=40, sauce=('Spicy Schezwan Sauce', 0.035)),
       'Fiery Asian Schezwan tossed paneer, peppers & melted cheese toasted crisp on both sides.', 'quesadilla.jpg', 'Spicy', 12, False),
    _f('Cheesy Corns Quesadilla', 'Quesadillas', 200, _bom_quesadilla(paneer=0, cheese=44, sauce=('Creamy Liquid Cheese Sauce', 22), extra=[('Sweet Corn & Bell Peppers', 45)]),
       'Creamy melted cheese & juicy golden sweet corn kernels toasted to perfection.', 'quesadilla.jpg', 'Mild', 11, False),

    # ---- FRIES ----
    _f('Fries', 'Fries', 110, _bom_fries(170, cheese_ml=0, spice=('Signature Frankie Masala', 3)),
       'Golden crisp classic French fries lightly salted and dusted with house seasoning, served hot with dip.', 'fries.jpg', 'Mild', 7, False),
    _f('Peri Peri Fries', 'Fries', 130, _bom_fries(180, cheese_ml=0, spice=('Peri Peri Seasoning', 6), sauce=('Eggless Garlic Mayo', 0.02)),
       'Crispy golden French fries tossed generously in fiery peri-peri masala with creamy dip.', 'fries.jpg', 'Spicy', 8, True),
    _f('Tropical Fries', 'Fries', 150, _bom_fries(185, cheese_ml=20, spice=('Peri Peri Seasoning', 4), sauce=('Smoky BBQ & Chipotle Sauce', 0.025), extra=[('Jalapenos & Herbs Mix', 10)]),
       'Zesty sweet-spicy chipotle & tropical herb glaze over crunchy fries.', 'fries.jpg', 'Medium', 9, False),
    _f('Tabasco Fries', 'Fries', 160, _bom_fries(185, cheese_ml=25, spice=('Peri Peri Seasoning', 5), sauce=('Smoky BBQ & Chipotle Sauce', 0.025), extra=[('Jalapenos & Herbs Mix', 15)]),
       'Fiery Tabasco chilli drizzle & jalapenos layered over crispy golden fries.', 'fries.jpg', 'Spicy', 9, False),
    _f('Pepperoni Pizza Fries', 'Fries', 160, _bom_fries(185, cheese_ml=30, spice=('Signature Frankie Masala', 3), sauce=('Pizza & Mexicana Sauce', 0.03), extra=[('Processed Cheese (Grated)', 24), ('Jalapenos & Herbs Mix', 10)]),
       'Pure Veg Italian pizza-loaded fries topped with tangy herb marinara, melted cheese & jalapeno coins.', 'fries.jpg', 'Medium', 10, False),
    _f('Mac & Cheese Fries', 'Fries', 160, _bom_fries(190, cheese_ml=45, spice=('Signature Frankie Masala', 2), sauce=None, extra=[('Processed Cheese (Grated)', 28)]),
       'Ultra-rich creamy cheddar mac-style cheese sauce poured generously over golden crisp fries.', 'fries.jpg', 'Mild', 10, True),
    _f('Killer Garlic Fries', 'Fries', 160, _bom_fries(185, cheese_ml=20, spice=('Peri Peri Seasoning', 4), sauce=('Eggless Garlic Mayo', 0.03), extra=[('Spicy Schezwan Sauce', 0.015)]),
       'Punchy roasted garlic mayo & bold chilli seasoning tossed with crisp French fries.', 'fries.jpg', 'Spicy', 9, False),
    _f('Loaded BBQ Fries', 'Fries', 160, _bom_fries(190, cheese_ml=30, spice=('Signature Frankie Masala', 3), sauce=('Smoky BBQ & Chipotle Sauce', 0.03), extra=[('Jalapenos & Herbs Mix', 12)]),
       'Smoky BBQ drizzle, warm cheese sauce, herbs & jalapeno slices loaded over crispy fries.', 'fries.jpg', 'Spicy', 10, False),
    _f('Garlic Cheese Fries', 'Fries', 160, _bom_fries(190, cheese_ml=40, spice=('Signature Frankie Masala', 2), sauce=('Eggless Garlic Mayo', 0.025), extra=[('Processed Cheese (Grated)', 22)]),
       'Warm liquid cheese sauce paired with fragrant eggless garlic mayo over crisp golden fries.', 'fries.jpg', 'Spicy', 10, False),

    # ---- BURGERS ----
    _f('Classic Veggie Burger', 'Burgers', 90, _bom_burger(cheese_slices=0, sauce=('Eggless Garlic Mayo', 0.02)),
       'Crisp golden herb vegetable patty on a toasted sesame bun with fresh lettuce, tomato & classic mayo.', 'burger.jpg', 'Mild', 8, False),
    _f('Spicy Veggie Burger', 'Burgers', 100, _bom_burger(cheese_slices=0, sauce=('Spicy Schezwan Sauce', 0.02), extra=[('Peri Peri Seasoning', 3)]),
       'Zesty spiced veggie patty with fiery house chilli glaze, crisp lettuce & toasted brioche bun.', 'burger.jpg', 'Spicy', 8, False),
    _f('Twin Twist Burger', 'Burgers', 100, _bom_burger(cheese_slices=1, sauce=('Eggless Garlic Mayo', 0.02), extra=[('Smoky BBQ & Chipotle Sauce', 0.015)]),
       'Sweet-smoky chipotle meets creamy garlic mayo on a crunchy veg patty with melted cheddar.', 'burger.jpg', 'Medium', 9, False),
    _f('Mexican Burger', 'Burgers', 120, _bom_burger(cheese_slices=1, sauce=('Pizza & Mexicana Sauce', 0.025), extra=[('Jalapenos & Herbs Mix', 14), ('Sweet Corn & Bell Peppers', 20)]),
       'Fiery Mexican salsa, jalapeno rings, crunchy corn, melted cheddar & crisp herb veggie patty.', 'burger.jpg', 'Spicy', 9, False),
    _f('Double Cheese Burger', 'Burgers', 130, _bom_burger(cheese_slices=2, sauce=('Eggless Garlic Mayo', 0.02), extra=[('Creamy Liquid Cheese Sauce', 18)]),
       'Double slices of melted cheddar cheese + warm liquid cheese drizzle over crispy veg patty & brioche bun.', 'burger.jpg', 'Mild', 9, True),
    _f('Cheesy Jalapeno Burger', 'Burgers', 130, _bom_burger(cheese_slices=1, sauce=('Smoky BBQ & Chipotle Sauce', 0.02), extra=[('Creamy Liquid Cheese Sauce', 18), ('Jalapenos & Herbs Mix', 16)]),
       'Tangy jalapeno peppers, melted cheddar slice & warm cheese sauce on a toasted sesame bun.', 'burger.jpg', 'Spicy', 9, True),
]

# Highlight order IDs/names placed on Page 1 of POS & Orders ("limited options across all sections")
POS_FEATURED_NAMES_ORDER = [
    'Classic Veg Aloo Frankie',
    'Frankie Station Sp.',
    'Cheese Chilli Paneer Jain Frankie',
    'Cheese Chilli Paneer Quesadilla',
    'Peri Peri Fries',
    'Classic Veggie Burger',
    'Schezwan Paneer Frankie',
    'Cheese Mayo Veg Frankie',
    'Tandoori Aloo Tikki Frankie',
    'Classic Chesse Overload Frankie',
    'Franki Station Special',
    'Classic Veg Frankie',
]

# Resolve image slugs for all MENU_BOARD_ITEMS dynamically too
for _it in MENU_BOARD_ITEMS:
    IMAGE_SLUG_BY_NAME[_it['name']] = _it['image_slug']


def infer_dish_groups_from_categories(categories):
    """Map variety categories using an ingredient into top-level inventory filter groups."""
    groups = set()
    for cat in categories:
        if cat in ('Veg', 'Paneer & Cheese', 'Special', 'Jain Frankie'):
            groups.add('Frankie')
        elif cat == 'Quesadillas':
            groups.add('Quesadillas')
        elif cat == 'Burgers':
            groups.add('Burgers')
        elif cat == 'Fries':
            groups.add('Fries')
    return sorted(groups)


def sync_full_menu_into_pos_db():
    """
    Idempotently add any missing ingredients, menu items, and BOM recipes into the active POS DB
    WITHOUT deleting existing orders, stock levels, or custom admin edits.
    """
    from .models import FrankieVariety, Ingredient, RecipeItem

    ing_by_name = {i.name: i for i in Ingredient.objects.all()}
    next_ing_ord = max((i.display_order for i in ing_by_name.values()), default=0) + 1
    created_ings = 0
    for name, cat, unit, cur, tgt, min_al, cost, sup in EXTENDED_INGREDIENTS:
        if name not in ing_by_name:
            ing_by_name[name] = Ingredient.objects.create(
                name=name,
                category=cat,
                unit=unit,
                current_stock=cur,
                target_stock=tgt,
                min_alert=min_al,
                cost_per_unit=cost,
                supplier=sup,
                display_order=next_ing_ord,
            )
            next_ing_ord += 1
            created_ings += 1

    var_by_name = {v.name: v for v in FrankieVariety.objects.all()}
    next_var_ord = max((v.display_order for v in var_by_name.values()), default=0) + 1
    created_vars = 0
    for item in MENU_BOARD_ITEMS:
        v = var_by_name.get(item['name'])
        if v is None:
            v = FrankieVariety.objects.create(
                name=item['name'],
                category=item['category'],
                selling_price=item['selling_price'],
                image_url=f"/static/pos/images/{item['image_slug']}",
                display_order=next_var_ord,
            )
            var_by_name[item['name']] = v
            next_var_ord += 1
            created_vars += 1
            for r_idx, (ing_name, qty) in enumerate(item['bom'], start=1):
                ing = ing_by_name.get(ing_name)
                if ing:
                    RecipeItem.objects.create(
                        frankie=v,
                        ingredient=ing,
                        quantity=qty,
                        display_order=r_idx,
                    )

    # Backfill static food image thumbnails for original 7 varieties if blank
    for v_name, slug in IMAGE_SLUG_BY_NAME.items():
        v = var_by_name.get(v_name)
        if v and not (v.image_url or '').strip() and not v.image_file:
            v.image_url = f'/static/pos/images/{slug}'
            v.save(update_fields=['image_url'])

    # Order Page 1 cleanly so POS & Orders initially shows featured picks across Frankie, Jain, Quesadilla, Fries, Burger
    rank_map = {n: idx + 1 for idx, n in enumerate(POS_FEATURED_NAMES_ORDER)}
    tail_idx = len(POS_FEATURED_NAMES_ORDER) + 1
    for v in FrankieVariety.objects.all().order_by('id'):
        desired = rank_map.get(v.name)
        if desired is None:
            desired = tail_idx
            tail_idx += 1
        if v.display_order != desired:
            v.display_order = desired
            v.save(update_fields=['display_order'])

    return {'created_ingredients': created_ings, 'created_varieties': created_vars}
