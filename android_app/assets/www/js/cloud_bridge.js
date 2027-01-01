(function () {
  'use strict';

  var PROFILE_STORAGE_KEY = 'fs_customer_profile_v1';
  var CUSTOM_SERVER_KEY = 'fs_live_pos_server_url_v1';

  var STEPS_META = [
    { step: 1, key: 'received', label: 'Order Received', subtitle: 'Confirmed at counter' },
    { step: 2, key: 'preparing', label: 'Order Preparing', subtitle: 'Rolling & grilling fresh' },
    { step: 3, key: 'ready', label: 'Order Ready', subtitle: 'Ready at pickup counter' },
    { step: 4, key: 'packed', label: 'Packed & Quality Check', subtitle: 'Wrapped hot with chutneys' },
    { step: 5, key: 'completed', label: 'Completed / Served', subtitle: 'Handed to customer' },
  ];

  function readJsonScript(id, fallbackVal) {
    var el = document.getElementById(id);
    if (!el) return fallbackVal;
    try {
      return JSON.parse(el.textContent);
    } catch (_err) {
      return fallbackVal;
    }
  }

  function makeJsonResponse(obj, statusCode) {
    var code = statusCode || 200;
    return Promise.resolve({
      ok: code >= 200 && code < 300,
      status: code,
      json: function () {
        return Promise.resolve(obj);
      },
    });
  }

  function todayIso() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function nowTimeLabel() {
    var d = new Date();
    var h = d.getHours();
    var mins = String(d.getMinutes()).padStart(2, '0');
    var ampm = h >= 12 ? 'pm' : 'am';
    h = h % 12 || 12;
    return h + ':' + mins + ' ' + ampm;
  }

  function buildSteps(curStep, isCancelled) {
    var isCompleted = !isCancelled && curStep >= 5;
    return STEPS_META.map(function (st) {
      var state = isCancelled
        ? 'cancelled'
        : isCompleted || st.step < curStep
        ? 'done'
        : st.step === curStep
        ? 'current'
        : 'upcoming';
      return {
        step: st.step,
        key: st.key,
        label: st.label,
        subtitle: st.subtitle,
        state: state,
      };
    });
  }

  function formatOrder(o) {
    var step = o.status === 'Completed' ? 5 : Math.max(1, Math.min(5, Number(o.tracker_step || 1)));
    var isCancelled = o.status === 'Cancelled';
    var canCancel = o.can_cancel !== undefined ? (Boolean(o.can_cancel) && o.status === 'Preparing') : o.status === 'Preparing';
    var items = (o.items || []).map(function (it) {
      return Object.assign({}, it, {
        spice_level: (it.spice_level || 'Medium').trim() || 'Medium',
        custom_note: (it.custom_note || '').trim(),
      });
    });
    var itemsSummary = items
      .map(function (it) {
        return it.quantity + '× ' + it.frankie_name;
      })
      .join(', ');
    var customSummary =
      o.customizations_summary ||
      items
        .filter(function (it) {
          return Boolean(it.custom_note) || (it.spice_level && it.spice_level !== 'Medium');
        })
        .map(function (it) {
          var detail = it.custom_note ? it.spice_level + ' • ' + it.custom_note : it.spice_level;
          return it.quantity + '× ' + it.frankie_name + ': ' + detail;
        })
        .join(' | ');
    var noteDisplay = [o.customer_name, o.customer_phone, o.table_or_note].filter(Boolean).join(' • ') || o.order_type;
    return {
      order_number: Number(o.order_number),
      provisional_number: o.provisional_number ? Number(o.provisional_number) : Number(o.order_number),
      cloud_doc_id: o.cloud_doc_id || '',
      station_epoch: o.station_epoch || '',
      source: o.source || 'Customer App',
      created_at_iso: o.created_at_iso || '',
      customer_uid: o.customer_uid || '',
      pos_synced: Boolean(o.pos_synced),
      cancel_requested: Boolean(o.cancel_requested),
      cancel_rejected: Boolean(o.cancel_rejected),
      order_type: o.order_type || 'Takeaway / Parcel',
      customer_name: o.customer_name || 'Customer',
      customer_display: o.customer_display || noteDisplay,
      customer_phone: o.customer_phone || '',
      table_or_note: o.table_or_note || '',
      payment_method: o.payment_method || 'Cash on Delivery',
      order_date: o.order_date || todayIso(),
      time_label: o.time_label || nowTimeLabel(),
      subtotal: Number(o.subtotal || 0),
      gst: Number(o.gst || 0),
      total: Number(o.total || 0),
      status: o.status || 'Preparing',
      tracker_step: step,
      progress_pct: isCancelled ? 0 : Math.round(((step - 1) / 4) * 100),
      can_cancel: canCancel,
      steps: buildSteps(step, isCancelled),
      items: items,
      items_summary: itemsSummary,
      customizations_summary: customSummary,
    };
  }

  function encodeFsValue(val) {
    if (val === null || val === undefined) return { nullValue: null };
    if (typeof val === 'boolean') return { booleanValue: val };
    if (typeof val === 'number') {
      if (Number.isInteger(val)) return { integerValue: String(val) };
      return { doubleValue: val };
    }
    if (Array.isArray(val)) {
      return {
        arrayValue: {
          values: val.map(encodeFsValue),
        },
      };
    }
    if (typeof val === 'object') {
      var fields = {};
      Object.keys(val).forEach(function (k) {
        if (val[k] !== undefined) {
          fields[k] = encodeFsValue(val[k]);
        }
      });
      return { mapValue: { fields: fields } };
    }
    return { stringValue: String(val) };
  }

  function decodeFsValue(v) {
    if (!v || typeof v !== 'object') return null;
    if ('nullValue' in v) return null;
    if ('booleanValue' in v) return Boolean(v.booleanValue);
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('stringValue' in v) return v.stringValue;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) {
      var vals = (v.arrayValue && v.arrayValue.values) || [];
      return vals.map(decodeFsValue);
    }
    if ('mapValue' in v) {
      return decodeFsFields((v.mapValue && v.mapValue.fields) || {});
    }
    return null;
  }

  function decodeFsFields(fields) {
    var out = {};
    if (!fields) return out;
    Object.keys(fields).forEach(function (k) {
      out[k] = decodeFsValue(fields[k]);
    });
    return out;
  }

  function delayMs(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function buildDefaultItems(imagePrefix) {
    return [
      {"id": 1, "name": "Classic Veg Aloo Frankie", "category": "Veg", "description": "Butter-toasted roti filled with spiced potato masala, crunchy cabbage & onions, tangy mint chutney & eggless garlic mayo.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Eggless Garlic Mayo", "selling_price": 70, "available_qty": 39, "is_bestseller": true, "prep_minutes": 8, "spice_tag": "Medium", "image_url": imagePrefix + "classic-veg-aloo.jpg"},
      {"id": 2, "name": "Schezwan Paneer Frankie", "category": "Paneer & Cheese", "description": "Soft malai paneer cubes tossed in fiery Schezwan sauce with crisp shredded veggies, fresh mint chutney & toasted butter wrap.", "ingredients_text": "Frankie Roti / Wrap • Malai Paneer Cubes • Spicy Schezwan Sauce • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter", "selling_price": 120, "available_qty": 23, "is_bestseller": true, "prep_minutes": 10, "spice_tag": "Spicy", "image_url": imagePrefix + "schezwan-paneer.jpg"},
      {"id": 3, "name": "Cheese Mayo Veg Frankie", "category": "Paneer & Cheese", "description": "Creamy eggless garlic mayo and melted grated cheese layered generously over spiced aloo masala and crunchy slaw.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Processed Cheese (Grated) • Eggless Garlic Mayo • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter", "selling_price": 100, "available_qty": 39, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Mild", "image_url": imagePrefix + "cheese-mayo-veg.jpg"},
      {"id": 4, "name": "Tandoori Aloo Tikki Frankie", "category": "Veg", "description": "Smoky aloo tikki masala paired with spicy Schezwan kick, cooling mint coriander chutney, creamy mayo & toasted wrap.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Eggless Garlic Mayo • Mint Coriander Chutney • Shredded Cabbage & Onion • Signature Frankie Masala • Salted Butter • Spicy Schezwan Sauce", "selling_price": 85, "available_qty": 37, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Spicy", "image_url": imagePrefix + "tandoori-aloo-tikki.jpg"},
      {"id": 5, "name": "Classic Chesse Overload Frankie", "category": "Paneer & Cheese", "description": "Pure melted cheese heaven wrapped with crunchy cabbage, red onions and our signature tangy street-style masala.", "ingredients_text": "Frankie Roti / Wrap • Processed Cheese (Grated) • Shredded Cabbage & Onion • Signature Frankie Masala", "selling_price": 110, "available_qty": 74, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Mild", "image_url": imagePrefix + "cheese-overload.jpg"},
      {"id": 6, "name": "Franki Station Special", "category": "Special", "description": "Our #1 bestseller! Grilled malai paneer cubes + loaded melted cheese, crunchy slaw and extra signature Frankie masala.", "ingredients_text": "Frankie Roti / Wrap • Malai Paneer Cubes • Processed Cheese (Grated) • Shredded Cabbage & Onion • Signature Frankie Masala", "selling_price": 150, "available_qty": 74, "is_bestseller": true, "prep_minutes": 12, "spice_tag": "Medium", "image_url": imagePrefix + "station-special.jpg"},
      {"id": 7, "name": "Classic Veg Frankie", "category": "Veg", "description": "Traditional Mumbai-style potato masala roll seasoned with signature Frankie spice mix and rich salted butter.", "ingredients_text": "Spiced Aloo Masala • Signature Frankie Masala • Salted Butter", "selling_price": 110, "available_qty": 342, "is_bestseller": false, "prep_minutes": 8, "spice_tag": "Medium", "image_url": imagePrefix + "classic-veg.jpg"},
      {"id": 8, "name": "Frankie Station Sp.", "category": "Special", "description": "Signature Frankie Station special loaded with soft paneer cubes, melted cheese, sweet corn, smoky chipotle sauce & house spices.", "ingredients_text": "Frankie Roti / Wrap • Malai Paneer Cubes • Processed Cheese (Grated) • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Smoky BBQ & Chipotle Sauce • Sweet Corn & Bell Peppers", "selling_price": 160, "available_qty": 35, "is_bestseller": true, "prep_minutes": 12, "spice_tag": "Medium", "image_url": imagePrefix + "station-special.jpg"},
      {"id": 9, "name": "Cheese Chilli Paneer Frankie", "category": "Paneer & Cheese", "description": "Fiery green chilli & malai paneer cubes tossed with melted cheese, crunchy cabbage & butter-toasted wrap.", "ingredients_text": "Frankie Roti / Wrap • Malai Paneer Cubes • Processed Cheese (Grated) • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Spicy Schezwan Sauce • Jalapenos & Herbs Mix", "selling_price": 130, "available_qty": 35, "is_bestseller": true, "prep_minutes": 10, "spice_tag": "Spicy", "image_url": imagePrefix + "schezwan-paneer.jpg"},
      {"id": 10, "name": "Cheesy Mad Mix Frankie", "category": "Paneer & Cheese", "description": "Best of everything! Aloo masala, malai paneer cubes, loaded melted cheese, corn & creamy garlic mayo.", "ingredients_text": "Frankie Roti / Wrap • Malai Paneer Cubes • Processed Cheese (Grated) • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Eggless Garlic Mayo • Spiced Aloo Masala • Sweet Corn & Bell Peppers", "selling_price": 150, "available_qty": 35, "is_bestseller": false, "prep_minutes": 11, "spice_tag": "Medium", "image_url": imagePrefix + "cheese-overload.jpg"},
      {"id": 11, "name": "Cheese Chilli Garlic Frankie", "category": "Paneer & Cheese", "description": "Bold roasted garlic mayo fused with spicy chilli notes and gooey grated cheese in a crisp butter roti.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Eggless Garlic Mayo • Spicy Schezwan Sauce • Jalapenos & Herbs Mix", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Spicy", "image_url": imagePrefix + "cheese-mayo-veg.jpg"},
      {"id": 12, "name": "Mad Mix Frankie", "category": "Veg", "description": "Power-packed medley of spiced aloo masala, paneer cubes, sweet corn, zesty sauces & crisp veggies.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Spicy Schezwan Sauce • Malai Paneer Cubes • Sweet Corn & Bell Peppers", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Medium", "image_url": imagePrefix + "tandoori-aloo-tikki.jpg"},
      {"id": 13, "name": "Cheese Kadai Paneer Frankie", "category": "Paneer & Cheese", "description": "Rich kadai-spiced paneer tossed with crunchy bell peppers & melted cheese in a flaky toasted wrap.", "ingredients_text": "Frankie Roti / Wrap • Malai Paneer Cubes • Processed Cheese (Grated) • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Pizza & Mexicana Sauce • Sweet Corn & Bell Peppers", "selling_price": 140, "available_qty": 35, "is_bestseller": false, "prep_minutes": 11, "spice_tag": "Medium", "image_url": imagePrefix + "schezwan-paneer.jpg"},
      {"id": 14, "name": "Cheese Chilli Mint Frankie", "category": "Paneer & Cheese", "description": "Refreshing garden mint chutney spiked with zesty green chillies and melted grated cheese.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Mint Coriander Chutney • Jalapenos & Herbs Mix", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Spicy", "image_url": imagePrefix + "cheese-mayo-veg.jpg"},
      {"id": 15, "name": "Pizza Punch Frankie", "category": "Paneer & Cheese", "description": "Italian herb pizza sauce, sweet corn, bell peppers and gooey melted cheese wrapped hot on the tawa.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Pizza & Mexicana Sauce • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Medium", "image_url": imagePrefix + "cheese-overload.jpg"},
      {"id": 16, "name": "Paneer Makhani Frankie", "category": "Paneer & Cheese", "description": "Velvety spiced makhani-style paneer roll drizzled with rich butter, creamy sauce & crisp slaw.", "ingredients_text": "Frankie Roti / Wrap • Malai Paneer Cubes • Processed Cheese (Grated) • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Smoky BBQ & Chipotle Sauce • Creamy Liquid Cheese Sauce", "selling_price": 150, "available_qty": 35, "is_bestseller": true, "prep_minutes": 11, "spice_tag": "Mild", "image_url": imagePrefix + "station-special.jpg"},
      {"id": 17, "name": "Asian Spicy Delight Frankie", "category": "Veg", "description": "Wok-tossed Indo-Asian spiced veggies, crisp peppers, fiery Schezwan drizzle & melted cheese.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Spicy Schezwan Sauce • Sweet Corn & Bell Peppers • Malai Paneer Cubes", "selling_price": 150, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Spicy", "image_url": imagePrefix + "schezwan-paneer.jpg"},
      {"id": 18, "name": "Spicy Schezwan Frankie", "category": "Veg", "description": "Street-style spiced potato masala layered with bold red Schezwan sauce and crunchy onions.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Spicy Schezwan Sauce", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Spicy", "image_url": imagePrefix + "tandoori-aloo-tikki.jpg"},
      {"id": 19, "name": "Peri Peri Frankie", "category": "Veg", "description": "Zesty African peri-peri seasoned veggies & potato filling with cooling garlic mayo & cheese.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Eggless Garlic Mayo • Peri Peri Seasoning • Sweet Corn & Bell Peppers", "selling_price": 150, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Spicy", "image_url": imagePrefix + "tandoori-aloo-tikki.jpg"},
      {"id": 20, "name": "Cheese Delight Frankie", "category": "Paneer & Cheese", "description": "Smooth melted processed cheese generously folded over buttered aloo masala and fresh chutney.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Eggless Garlic Mayo", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Mild", "image_url": imagePrefix + "cheese-overload.jpg"},
      {"id": 21, "name": "Tabasco Delight Frankie", "category": "Veg", "description": "Fiery Tabasco & chipotle kick with jalapeno herbs, crisp veggies and toasted butter roti.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Smoky BBQ & Chipotle Sauce • Peri Peri Seasoning • Jalapenos & Herbs Mix", "selling_price": 150, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Spicy", "image_url": imagePrefix + "tandoori-aloo-tikki.jpg"},
      {"id": 22, "name": "Paneer Delight Frankie", "category": "Paneer & Cheese", "description": "Tender pan-tossed malai paneer cubes with cooling mint coriander chutney & house Frankie masala.", "ingredients_text": "Frankie Roti / Wrap • Malai Paneer Cubes • Processed Cheese (Grated) • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Eggless Garlic Mayo", "selling_price": 120, "available_qty": 35, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Mild", "image_url": imagePrefix + "schezwan-paneer.jpg"},
      {"id": 23, "name": "Cheese Chilli Corn Frankie", "category": "Paneer & Cheese", "description": "Sweet golden corn kernels, zesty green chillies & warm melted cheese wrapped in toasted roti.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Eggless Garlic Mayo • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Spicy", "image_url": imagePrefix + "cheese-mayo-veg.jpg"},
      {"id": 24, "name": "Italian Touch Frankie", "category": "Paneer & Cheese", "description": "Oregano-herb Italian red sauce, melted cheese & bell pepper crunch in a golden butter wrap.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Pizza & Mexicana Sauce • Jalapenos & Herbs Mix • Sweet Corn & Bell Peppers", "selling_price": 140, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Mild", "image_url": imagePrefix + "cheese-overload.jpg"},
      {"id": 25, "name": "Veggie Delight Frankie", "category": "Veg", "description": "Loaded fresh garden veggies, sweet corn, spiced aloo & tangy mint chutney in a crisp roti.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Eggless Garlic Mayo • Sweet Corn & Bell Peppers • Fresh Lettuce & Tomato", "selling_price": 120, "available_qty": 35, "is_bestseller": false, "prep_minutes": 8, "spice_tag": "Mild", "image_url": imagePrefix + "classic-veg-aloo.jpg"},
      {"id": 26, "name": "Cheesy Wizy Frankie", "category": "Paneer & Cheese", "description": "Double-cheese indulgence combining creamy liquid cheese sauce & grated cheese with paneer.", "ingredients_text": "Frankie Roti / Wrap • Malai Paneer Cubes • Processed Cheese (Grated) • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Creamy Liquid Cheese Sauce • Eggless Garlic Mayo", "selling_price": 150, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Mild", "image_url": imagePrefix + "cheese-overload.jpg"},
      {"id": 27, "name": "Smoky Barbecue Frankie", "category": "Veg", "description": "Hickory-smoked BBQ sauce glazed over toasted potato masala, crunchy onions and melted cheese.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Smoky BBQ & Chipotle Sauce • Sweet Corn & Bell Peppers", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Medium", "image_url": imagePrefix + "classic-veg.jpg"},
      {"id": 28, "name": "Yummy Mint Frankie", "category": "Veg", "description": "Extra fresh in-house green mint & coriander chutney balanced with creamy mayo & potato masala.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Mint Coriander Chutney • Eggless Garlic Mayo", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 8, "spice_tag": "Medium", "image_url": imagePrefix + "classic-veg-aloo.jpg"},
      {"id": 29, "name": "Cheese Corn Frankie", "category": "Paneer & Cheese", "description": "Juicy golden sweet corn bathed in rich melted cheese inside our signature butter-toasted roll.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Creamy Liquid Cheese Sauce • Sweet Corn & Bell Peppers", "selling_price": 150, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Mild", "image_url": imagePrefix + "cheese-mayo-veg.jpg"},
      {"id": 30, "name": "Burger...ish Frankie", "category": "Veg", "description": "Signature fusion roll packed with a crispy crushed herb veggie patty, burger mayo & cheddar!", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Smoky BBQ & Chipotle Sauce • Crispy Veggie Burger Patty • Cheddar Cheese Slices • Fresh Lettuce & Tomato", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Medium", "image_url": imagePrefix + "classic-veg.jpg"},
      {"id": 31, "name": "Smoky Tex Mex Frankie", "category": "Veg", "description": "Tex-Mex spiced beans/corn veggies, fiery jalapenos, salsa glaze & cheese wrapped hot.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Pizza & Mexicana Sauce • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix", "selling_price": 140, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Spicy", "image_url": imagePrefix + "tandoori-aloo-tikki.jpg"},
      {"id": 32, "name": "Tandoori Tadka Frankie", "category": "Veg", "description": "Char-roasted tandoori spice tadka infused with smoky sauce, garlic mayo and crunchy slaw.", "ingredients_text": "Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Smoky BBQ & Chipotle Sauce • Spicy Schezwan Sauce • Peri Peri Seasoning", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Medium", "image_url": imagePrefix + "tandoori-aloo-tikki.jpg"},
      {"id": 33, "name": "Cheese Chilli Paneer Jain Frankie", "category": "Jain Frankie", "description": "100% Jain (No Onion, No Garlic, No Potato): spicy paneer cubes, melted cheese & bell peppers in butter wrap.", "ingredients_text": "Frankie Roti / Wrap • Sweet Corn & Bell Peppers • Fresh Lettuce & Tomato • Signature Frankie Masala • Salted Butter • Malai Paneer Cubes • Processed Cheese (Grated) • Mint Coriander Chutney", "selling_price": 130, "available_qty": 35, "is_bestseller": true, "prep_minutes": 10, "spice_tag": "Spicy", "image_url": imagePrefix + "jain-frankie.jpg"},
      {"id": 34, "name": "Mad Mix Jain Frankie", "category": "Jain Frankie", "description": "100% Jain (No Onion, No Garlic, No Potato): paneer cubes, golden corn, crunchy capsicum & signature spices.", "ingredients_text": "Frankie Roti / Wrap • Sweet Corn & Bell Peppers • Fresh Lettuce & Tomato • Signature Frankie Masala • Salted Butter • Malai Paneer Cubes • Processed Cheese (Grated) • Mint Coriander Chutney", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Medium", "image_url": imagePrefix + "jain-frankie.jpg"},
      {"id": 35, "name": "Cheesy Mad Mix Jain Frankie", "category": "Jain Frankie", "description": "100% Jain loaded edition with double melted cheese, paneer cubes, sweet corn & capsicum.", "ingredients_text": "Frankie Roti / Wrap • Sweet Corn & Bell Peppers • Fresh Lettuce & Tomato • Signature Frankie Masala • Salted Butter • Malai Paneer Cubes • Processed Cheese (Grated) • Creamy Liquid Cheese Sauce", "selling_price": 150, "available_qty": 35, "is_bestseller": false, "prep_minutes": 11, "spice_tag": "Medium", "image_url": imagePrefix + "jain-frankie.jpg"},
      {"id": 36, "name": "Pizza Punch Jain Frankie", "category": "Jain Frankie", "description": "100% Jain herb tomato pizza flavor with melted mozzarella-style cheese & bell peppers.", "ingredients_text": "Frankie Roti / Wrap • Sweet Corn & Bell Peppers • Fresh Lettuce & Tomato • Signature Frankie Masala • Salted Butter • Malai Paneer Cubes • Processed Cheese (Grated) • Pizza & Mexicana Sauce", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Medium", "image_url": imagePrefix + "jain-frankie.jpg"},
      {"id": 37, "name": "Cheese Chilli Corn Jain Frankie", "category": "Jain Frankie", "description": "100% Jain spicy green chillies, juicy sweet corn kernels and melted cheese in a crisp butter roti.", "ingredients_text": "Frankie Roti / Wrap • Sweet Corn & Bell Peppers • Fresh Lettuce & Tomato • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Jalapenos & Herbs Mix", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Spicy", "image_url": imagePrefix + "jain-frankie.jpg"},
      {"id": 38, "name": "Paneer Delight Jain Frankie", "category": "Jain Frankie", "description": "100% Jain soft malai paneer cubes tossed gently in mint coriander chutney & house masala.", "ingredients_text": "Frankie Roti / Wrap • Sweet Corn & Bell Peppers • Fresh Lettuce & Tomato • Signature Frankie Masala • Salted Butter • Malai Paneer Cubes • Processed Cheese (Grated) • Mint Coriander Chutney", "selling_price": 120, "available_qty": 35, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Mild", "image_url": imagePrefix + "jain-frankie.jpg"},
      {"id": 39, "name": "Cheesy Wizy Jain Frankie", "category": "Jain Frankie", "description": "100% Jain ultra-creamy liquid & grated cheese wrap with paneer and crunchy capsicum.", "ingredients_text": "Frankie Roti / Wrap • Sweet Corn & Bell Peppers • Fresh Lettuce & Tomato • Signature Frankie Masala • Salted Butter • Malai Paneer Cubes • Processed Cheese (Grated) • Creamy Liquid Cheese Sauce", "selling_price": 150, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Mild", "image_url": imagePrefix + "jain-frankie.jpg"},
      {"id": 40, "name": "Corn Delight Jain Frankie", "category": "Jain Frankie", "description": "100% Jain golden sweet corn, diced bell peppers, tomato & soothing green chutney.", "ingredients_text": "Frankie Roti / Wrap • Sweet Corn & Bell Peppers • Fresh Lettuce & Tomato • Signature Frankie Masala • Salted Butter • Processed Cheese (Grated) • Mint Coriander Chutney", "selling_price": 130, "available_qty": 35, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Mild", "image_url": imagePrefix + "jain-frankie.jpg"},
      {"id": 41, "name": "Cheese Chilli Paneer Quesadilla", "category": "Quesadillas", "description": "Crisp pan-toasted large tortilla stuffed with spiced paneer cubes, melted cheese, chillies, corn & bell peppers.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Malai Paneer Cubes • Spicy Schezwan Sauce", "selling_price": 210, "available_qty": 35, "is_bestseller": true, "prep_minutes": 12, "spice_tag": "Spicy", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 42, "name": "Cheese Chilli Corns Quesadilla", "category": "Quesadillas", "description": "Loaded golden sweet corn, green chillies & gooey melted cheese grilled to golden crispness.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Spicy Schezwan Sauce • Sweet Corn & Bell Peppers", "selling_price": 210, "available_qty": 35, "is_bestseller": false, "prep_minutes": 11, "spice_tag": "Spicy", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 43, "name": "Cheesy Mad Mix Quesadilla", "category": "Quesadillas", "description": "Signature stuffed tortilla bursting with paneer, corn, bell peppers, jalapenos & extra cheese.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Malai Paneer Cubes • Creamy Liquid Cheese Sauce", "selling_price": 210, "available_qty": 35, "is_bestseller": false, "prep_minutes": 12, "spice_tag": "Medium", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 44, "name": "Paneer Makhani Quesadilla", "category": "Quesadillas", "description": "Royal Indian makhani-spiced paneer & melting cheese toasted inside a buttery folded tortilla with salsa dip.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Malai Paneer Cubes • Smoky BBQ & Chipotle Sauce • Creamy Liquid Cheese Sauce", "selling_price": 230, "available_qty": 35, "is_bestseller": true, "prep_minutes": 12, "spice_tag": "Mild", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 45, "name": "Pizza Punch Quesadilla", "category": "Quesadillas", "description": "Tangy herb pizza sauce, sweet corn, capsicum & bubbling cheese cut into 4 crispy wedges.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Malai Paneer Cubes • Pizza & Mexicana Sauce", "selling_price": 210, "available_qty": 35, "is_bestseller": false, "prep_minutes": 11, "spice_tag": "Medium", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 46, "name": "Pepperazzi Quesadilla", "category": "Quesadillas", "description": "Tri-color crunchy bell peppers, crushed black pepper, jalapenos & melted cheese in a toasted tortilla.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Pizza & Mexicana Sauce • Sweet Corn & Bell Peppers", "selling_price": 200, "available_qty": 35, "is_bestseller": false, "prep_minutes": 11, "spice_tag": "Medium", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 47, "name": "Italian Touch Quesadilla", "category": "Quesadillas", "description": "Classic Italian herb seasoning, creamy garlic mayo, peppers & stretchy melted cheese wedges.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Malai Paneer Cubes • Pizza & Mexicana Sauce • Eggless Garlic Mayo", "selling_price": 220, "available_qty": 35, "is_bestseller": false, "prep_minutes": 12, "spice_tag": "Mild", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 48, "name": "Tabasco Delight Quesadilla", "category": "Quesadillas", "description": "Bold fiery Tabasco & chipotle heat balanced with gooey melted cheese, jalapenos & paneer.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Malai Paneer Cubes • Smoky BBQ & Chipotle Sauce • Peri Peri Seasoning", "selling_price": 230, "available_qty": 35, "is_bestseller": false, "prep_minutes": 12, "spice_tag": "Spicy", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 49, "name": "Paneer Delight Quesadilla", "category": "Quesadillas", "description": "Soft marinated paneer cubes, mild spices, bell peppers & melted cheese folded in toasted wrap.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Malai Paneer Cubes • Mint Coriander Chutney", "selling_price": 200, "available_qty": 35, "is_bestseller": false, "prep_minutes": 11, "spice_tag": "Mild", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 50, "name": "Cheesy Wizy Quesadilla", "category": "Quesadillas", "description": "Ultimate 2-cheese toasted quesadilla overflowing with liquid cheddar sauce & grated mozzarella.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Malai Paneer Cubes • Creamy Liquid Cheese Sauce", "selling_price": 220, "available_qty": 35, "is_bestseller": false, "prep_minutes": 12, "spice_tag": "Mild", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 51, "name": "Smoky Barbecue Quesadilla", "category": "Quesadillas", "description": "Sweet & smoky hickory BBQ glaze with grilled paneer, crunchy peppers and bubbling cheese.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Malai Paneer Cubes • Smoky BBQ & Chipotle Sauce", "selling_price": 210, "available_qty": 35, "is_bestseller": false, "prep_minutes": 11, "spice_tag": "Medium", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 52, "name": "Peri Peri Quesadilla", "category": "Quesadillas", "description": "Spicy African peri-peri crusted paneer & corn veggies with melted cheese & cooling dip.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Malai Paneer Cubes • Eggless Garlic Mayo • Peri Peri Seasoning", "selling_price": 220, "available_qty": 35, "is_bestseller": false, "prep_minutes": 12, "spice_tag": "Spicy", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 53, "name": "Asian Spicy Delight Quesadilla", "category": "Quesadillas", "description": "Fiery Asian Schezwan tossed paneer, peppers & melted cheese toasted crisp on both sides.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Malai Paneer Cubes • Spicy Schezwan Sauce", "selling_price": 220, "available_qty": 35, "is_bestseller": false, "prep_minutes": 12, "spice_tag": "Spicy", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 54, "name": "Cheesy Corns Quesadilla", "category": "Quesadillas", "description": "Creamy melted cheese & juicy golden sweet corn kernels toasted to perfection.", "ingredients_text": "Tortilla Wrap (Large) • Processed Cheese (Grated) • Sweet Corn & Bell Peppers • Jalapenos & Herbs Mix • Salted Butter • Creamy Liquid Cheese Sauce • Sweet Corn & Bell Peppers", "selling_price": 200, "available_qty": 35, "is_bestseller": false, "prep_minutes": 11, "spice_tag": "Mild", "image_url": imagePrefix + "quesadilla.jpg"},
      {"id": 55, "name": "Fries", "category": "Fries", "description": "Golden crisp classic French fries lightly salted and dusted with house seasoning, served hot with dip.", "ingredients_text": "Frozen French Fries • Salted Butter • Signature Frankie Masala", "selling_price": 110, "available_qty": 35, "is_bestseller": false, "prep_minutes": 7, "spice_tag": "Mild", "image_url": imagePrefix + "fries.jpg"},
      {"id": 56, "name": "Peri Peri Fries", "category": "Fries", "description": "Crispy golden French fries tossed generously in fiery peri-peri masala with creamy dip.", "ingredients_text": "Frozen French Fries • Salted Butter • Peri Peri Seasoning • Eggless Garlic Mayo", "selling_price": 130, "available_qty": 35, "is_bestseller": true, "prep_minutes": 8, "spice_tag": "Spicy", "image_url": imagePrefix + "fries.jpg"},
      {"id": 57, "name": "Tropical Fries", "category": "Fries", "description": "Zesty sweet-spicy chipotle & tropical herb glaze over crunchy fries.", "ingredients_text": "Frozen French Fries • Salted Butter • Peri Peri Seasoning • Creamy Liquid Cheese Sauce • Smoky BBQ & Chipotle Sauce • Jalapenos & Herbs Mix", "selling_price": 150, "available_qty": 35, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Medium", "image_url": imagePrefix + "fries.jpg"},
      {"id": 58, "name": "Tabasco Fries", "category": "Fries", "description": "Fiery Tabasco chilli drizzle & jalapenos layered over crispy golden fries.", "ingredients_text": "Frozen French Fries • Salted Butter • Peri Peri Seasoning • Creamy Liquid Cheese Sauce • Smoky BBQ & Chipotle Sauce • Jalapenos & Herbs Mix", "selling_price": 160, "available_qty": 35, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Spicy", "image_url": imagePrefix + "fries.jpg"},
      {"id": 59, "name": "Pepperoni Pizza Fries", "category": "Fries", "description": "Pure Veg Italian pizza-loaded fries topped with tangy herb marinara, melted cheese & jalapeno coins.", "ingredients_text": "Frozen French Fries • Salted Butter • Signature Frankie Masala • Creamy Liquid Cheese Sauce • Pizza & Mexicana Sauce • Processed Cheese (Grated) • Jalapenos & Herbs Mix", "selling_price": 160, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Medium", "image_url": imagePrefix + "fries.jpg"},
      {"id": 60, "name": "Mac & Cheese Fries", "category": "Fries", "description": "Ultra-rich creamy cheddar mac-style cheese sauce poured generously over golden crisp fries.", "ingredients_text": "Frozen French Fries • Salted Butter • Signature Frankie Masala • Creamy Liquid Cheese Sauce • Processed Cheese (Grated)", "selling_price": 160, "available_qty": 35, "is_bestseller": true, "prep_minutes": 10, "spice_tag": "Mild", "image_url": imagePrefix + "fries.jpg"},
      {"id": 61, "name": "Killer Garlic Fries", "category": "Fries", "description": "Punchy roasted garlic mayo & bold chilli seasoning tossed with crisp French fries.", "ingredients_text": "Frozen French Fries • Salted Butter • Peri Peri Seasoning • Creamy Liquid Cheese Sauce • Eggless Garlic Mayo • Spicy Schezwan Sauce", "selling_price": 160, "available_qty": 35, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Spicy", "image_url": imagePrefix + "fries.jpg"},
      {"id": 62, "name": "Loaded BBQ Fries", "category": "Fries", "description": "Smoky BBQ drizzle, warm cheese sauce, herbs & jalapeno slices loaded over crispy fries.", "ingredients_text": "Frozen French Fries • Salted Butter • Signature Frankie Masala • Creamy Liquid Cheese Sauce • Smoky BBQ & Chipotle Sauce • Jalapenos & Herbs Mix", "selling_price": 160, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Spicy", "image_url": imagePrefix + "fries.jpg"},
      {"id": 63, "name": "Garlic Cheese Fries", "category": "Fries", "description": "Warm liquid cheese sauce paired with fragrant eggless garlic mayo over crisp golden fries.", "ingredients_text": "Frozen French Fries • Salted Butter • Signature Frankie Masala • Creamy Liquid Cheese Sauce • Eggless Garlic Mayo • Processed Cheese (Grated)", "selling_price": 160, "available_qty": 35, "is_bestseller": false, "prep_minutes": 10, "spice_tag": "Spicy", "image_url": imagePrefix + "fries.jpg"},
      {"id": 64, "name": "Classic Veggie Burger", "category": "Burgers", "description": "Crisp golden herb vegetable patty on a toasted sesame bun with fresh lettuce, tomato & classic mayo.", "ingredients_text": "Burger Buns (Sesame) • Crispy Veggie Burger Patty • Fresh Lettuce & Tomato • Salted Butter • Eggless Garlic Mayo", "selling_price": 90, "available_qty": 35, "is_bestseller": false, "prep_minutes": 8, "spice_tag": "Mild", "image_url": imagePrefix + "burger.jpg"},
      {"id": 65, "name": "Spicy Veggie Burger", "category": "Burgers", "description": "Zesty spiced veggie patty with fiery house chilli glaze, crisp lettuce & toasted brioche bun.", "ingredients_text": "Burger Buns (Sesame) • Crispy Veggie Burger Patty • Fresh Lettuce & Tomato • Salted Butter • Spicy Schezwan Sauce • Peri Peri Seasoning", "selling_price": 100, "available_qty": 35, "is_bestseller": false, "prep_minutes": 8, "spice_tag": "Spicy", "image_url": imagePrefix + "burger.jpg"},
      {"id": 66, "name": "Twin Twist Burger", "category": "Burgers", "description": "Sweet-smoky chipotle meets creamy garlic mayo on a crunchy veg patty with melted cheddar.", "ingredients_text": "Burger Buns (Sesame) • Crispy Veggie Burger Patty • Fresh Lettuce & Tomato • Salted Butter • Cheddar Cheese Slices • Eggless Garlic Mayo • Smoky BBQ & Chipotle Sauce", "selling_price": 100, "available_qty": 35, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Medium", "image_url": imagePrefix + "burger.jpg"},
      {"id": 67, "name": "Mexican Burger", "category": "Burgers", "description": "Fiery Mexican salsa, jalapeno rings, crunchy corn, melted cheddar & crisp herb veggie patty.", "ingredients_text": "Burger Buns (Sesame) • Crispy Veggie Burger Patty • Fresh Lettuce & Tomato • Salted Butter • Cheddar Cheese Slices • Pizza & Mexicana Sauce • Jalapenos & Herbs Mix • Sweet Corn & Bell Peppers", "selling_price": 120, "available_qty": 35, "is_bestseller": false, "prep_minutes": 9, "spice_tag": "Spicy", "image_url": imagePrefix + "burger.jpg"},
      {"id": 68, "name": "Double Cheese Burger", "category": "Burgers", "description": "Double slices of melted cheddar cheese + warm liquid cheese drizzle over crispy veg patty & brioche bun.", "ingredients_text": "Burger Buns (Sesame) • Crispy Veggie Burger Patty • Fresh Lettuce & Tomato • Salted Butter • Cheddar Cheese Slices • Eggless Garlic Mayo • Creamy Liquid Cheese Sauce", "selling_price": 130, "available_qty": 35, "is_bestseller": true, "prep_minutes": 9, "spice_tag": "Mild", "image_url": imagePrefix + "burger.jpg"},
      {"id": 69, "name": "Cheesy Jalapeno Burger", "category": "Burgers", "description": "Tangy jalapeno peppers, melted cheddar slice & warm cheese sauce on a toasted sesame bun.", "ingredients_text": "Burger Buns (Sesame) • Crispy Veggie Burger Patty • Fresh Lettuce & Tomato • Salted Butter • Cheddar Cheese Slices • Smoky BBQ & Chipotle Sauce • Creamy Liquid Cheese Sauce • Jalapenos & Herbs Mix", "selling_price": 130, "available_qty": 35, "is_bestseller": true, "prep_minutes": 9, "spice_tag": "Spicy", "image_url": imagePrefix + "burger.jpg"}
    ];
  }
  function writeBootTag(id, val) {
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement('script');
      el.id = id;
      el.type = 'application/json';
      document.body.appendChild(el);
    }
    el.textContent = JSON.stringify(val);
  }

  function mount(opts) {
    var storagePrefix = opts.storagePrefix || 'fs_app';
    var imagePrefix = opts.imagePrefix || '/images/';
    var authStorageKey = opts.authStorageKey || 'fs_auth_user_v1';
    var loginPath = opts.loginPath || '/login.html';
    var modeName = opts.modeName || 'cloud_live';
    var customServerUrlGetter = opts.customServerUrlGetter || null;

    var STORAGE_MENU = storagePrefix + '_menu_v2';
    var STORAGE_NEXT_NUM = storagePrefix + '_next_num_v1';
    var STORAGE_EPOCH = storagePrefix + '_station_epoch_v1';

    function readAuthUser() {
      try {
        var raw = localStorage.getItem(authStorageKey);
        if (!raw) return null;
        var parsed = JSON.parse(raw);
        if (parsed && parsed.uid && parsed.emailVerified) {
          return parsed;
        }
      } catch (_err) {
        return null;
      }
      return null;
    }

    var authUser = readAuthUser();
    if (!authUser) {
      document.documentElement.style.visibility = 'hidden';
      window.location.replace(loginPath);
      return;
    }

    var uidSuffix = String(authUser.uid || authUser.email || 'guest')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_');
    var STORAGE_ORDERS = storagePrefix + '_orders_v2_' + uidSuffix;
    try {
      localStorage.removeItem(storagePrefix + '_orders_v1');
      localStorage.removeItem('fs_customer_order_nums_v1');
      localStorage.removeItem('fs_customer_profile_v1');
    } catch (_err) {}

    function saveAuthUser(userObj) {
      try {
        localStorage.setItem(authStorageKey, JSON.stringify(userObj));
      } catch (_err) {
        // Ignore storage write errors
      }
    }

    function clearAuthStorage() {
      localStorage.removeItem(authStorageKey);
      try {
        localStorage.removeItem('fs_customer_active_tab_v1');
        localStorage.removeItem('fs_customer_tracked_num_v2_' + uidSuffix);
        localStorage.removeItem(PROFILE_STORAGE_KEY);
      } catch (_err) {
        // Ignore cleanup error
      }
    }

    if (typeof opts.onLogout === 'function') {
      if (typeof window.frankieCustomerLogout !== 'function') {
        window.frankieCustomerLogout = opts.onLogout;
      }
    } else if (typeof window.frankieCustomerLogout !== 'function') {
      window.frankieCustomerLogout = function () {
        clearAuthStorage();
        window.location.replace(loginPath);
      };
    }

    var fbConfig = readJsonScript('firebase-web-config', {}) || {};
    var nativeFetch = window.fetch ? window.fetch.bind(window) : null;

    function getServerBaseUrl() {
      var raw = '';
      if (typeof customServerUrlGetter === 'function') {
        raw = String(customServerUrlGetter() || '').trim();
      }
      if (!raw) {
        raw = String(localStorage.getItem(CUSTOM_SERVER_KEY) || '').trim();
      }
      return raw.replace(/\/+$/, '');
    }

    function ensureSeeded() {
      if (!localStorage.getItem(STORAGE_MENU)) {
        localStorage.setItem(STORAGE_MENU, JSON.stringify(buildDefaultItems(imagePrefix)));
      }
      if (!localStorage.getItem(STORAGE_ORDERS)) {
        // Start clean with zero dummy orders whenever Firebase project is configured
        if (fbConfig && fbConfig.projectId && fbConfig.apiKey) {
          localStorage.setItem(STORAGE_ORDERS, JSON.stringify([]));
        } else {
          var today = todayIso();
          var seeded = [
            formatOrder({
              customer_uid: authUser.uid,
              order_number: 113,
              order_type: 'Takeaway / Parcel',
              customer_name: 'Walk-in Customer',
              order_date: today,
              time_label: '12:39 pm',
              subtotal: 110,
              gst: 6,
              total: 116,
              status: 'Preparing',
              tracker_step: 2,
              items: [
                {
                  menu_item_id: 5,
                  frankie_name: 'Classic Chesse Overload Frankie',
                  unit_price: 110,
                  quantity: 1,
                  spice_level: 'Mild',
                  custom_note: '',
                  line_total: 110,
                },
              ],
            }),
            formatOrder({
              customer_uid: authUser.uid,
              order_number: 112,
              order_type: 'Takeaway / Parcel',
              customer_name: 'Aarav Patel',
              customer_phone: '9876543210',
              table_or_note: 'Pickup counter',
              payment_method: 'UPI (PhonePe)',
              order_date: today,
              time_label: '12:22 pm',
              subtotal: 110,
              gst: 6,
              total: 116,
              status: 'Completed',
              tracker_step: 5,
              items: [
                {
                  menu_item_id: 7,
                  frankie_name: 'Classic Veg Frankie',
                  unit_price: 110,
                  quantity: 1,
                  spice_level: 'Medium',
                  custom_note: '',
                  line_total: 110,
                },
              ],
            }),
          ];
          localStorage.setItem(STORAGE_ORDERS, JSON.stringify(seeded));
        }
      }
      if (!localStorage.getItem(STORAGE_NEXT_NUM)) {
        localStorage.setItem(STORAGE_NEXT_NUM, '114');
      }
    }

    function getLocalMenuPayload() {
      ensureSeeded();
      var items = JSON.parse(localStorage.getItem(STORAGE_MENU) || '[]');
      var orders = JSON.parse(localStorage.getItem(STORAGE_ORDERS) || '[]');
      var nextNum = Number(localStorage.getItem(STORAGE_NEXT_NUM) || '114');
      var prepCnt = orders.filter(function (o) {
        return o.status === 'Preparing';
      }).length;
      return {
        mode: modeName,
        kitchen_status: 'Kitchen Open • 10–15 min prep',
        preparing_count: prepCnt,
        next_order_number: nextNum,
        items: items,
      };
    }

    function getOrdersList() {
      ensureSeeded();
      var list = JSON.parse(localStorage.getItem(STORAGE_ORDERS) || '[]');
      return list
        .filter(function (o) {
          return Boolean(o.customer_uid) && o.customer_uid === authUser.uid;
        })
        .map(formatOrder);
    }

    function saveOrdersList(list) {
      localStorage.setItem(STORAGE_ORDERS, JSON.stringify(list));
    }

    function resolveMenuItemImage(raw) {
      if (raw.image_url && /^https?:\/\//i.test(raw.image_url)) return raw.image_url;
      if (raw.image_name) return imagePrefix + raw.image_name;
      if (raw.image_url) {
        var clean = String(raw.image_url).replace(/^\/+images\//, '').replace(/^images\//, '');
        return imagePrefix + clean;
      }
      return imagePrefix + 'classic-veg-aloo.jpg';
    }

    function ensureValidIdToken(forceRefresh) {
      var latest = readAuthUser();
      if (latest) authUser = latest;
      if (!authUser || !authUser.idToken) return Promise.resolve(null);

      var exp = Number(authUser.tokenExpiresAt || 0);
      if (!forceRefresh && exp > Date.now() + 60000) {
        return Promise.resolve(authUser.idToken);
      }
      if (!authUser.refreshToken || !fbConfig.apiKey || !nativeFetch) {
        return Promise.resolve(authUser.idToken);
      }

      return nativeFetch('https://securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(fbConfig.apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(authUser.refreshToken),
      })
        .then(function (r) {
          return r.json().then(function (d) {
            return { ok: r.ok, d: d };
          });
        })
        .then(function (res) {
          if (res.ok && res.d && res.d.id_token) {
            authUser.idToken = res.d.id_token;
            authUser.refreshToken = res.d.refresh_token || authUser.refreshToken;
            authUser.tokenExpiresAt = Date.now() + Number(res.d.expires_in || 3600) * 1000;
            saveAuthUser(authUser);
          }
          return authUser.idToken;
        })
        .catch(function () {
          return authUser.idToken;
        });
    }

    function hasFirestoreCloud() {
      var u = readAuthUser() || authUser;
      return Boolean(fbConfig && fbConfig.projectId && fbConfig.apiKey && u && u.idToken && nativeFetch);
    }

    function firestoreBase() {
      return 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(fbConfig.projectId) + '/databases/(default)/documents';
    }

    function firestoreFetch(relPath, reqOpts, retryOnce) {
      var doRetry = retryOnce !== false;
      return ensureValidIdToken(false).then(function (token) {
        if (!token) throw new Error('missing_cloud_token');
        var headers = Object.assign(
          {
            Authorization: 'Bearer ' + token,
            'Content-Type': 'application/json',
          },
          (reqOpts && reqOpts.headers) || {}
        );
        return nativeFetch(firestoreBase() + relPath, {
          method: (reqOpts && reqOpts.method) || 'GET',
          headers: headers,
          cache: 'no-store',
          body: reqOpts && reqOpts.body ? reqOpts.body : undefined,
        }).then(function (res) {
          if (res.status === 401 && doRetry && authUser && authUser.refreshToken) {
            return ensureValidIdToken(true).then(function () {
              return firestoreFetch(relPath, reqOpts, false);
            });
          }
          return res.json().catch(function () {
            return {};
          }).then(function (json) {
            return { ok: res.ok, status: res.status, json: json };
          });
        });
      });
    }

    function directServerFetch(apiPath, optsArg) {
      var base = getServerBaseUrl();
      var mapped = apiPath.indexOf('/api/') === 0 ? apiPath.replace('/api/', '/customer-api/') : apiPath;
      return ensureValidIdToken(false).then(function (token) {
        var hdrs = Object.assign({}, (optsArg && optsArg.headers) || {});
        if (token) hdrs.Authorization = 'Bearer ' + token;
        return nativeFetch(base + mapped, {
          method: (optsArg && optsArg.method) || 'GET',
          headers: hdrs,
          body: optsArg && optsArg.body ? optsArg.body : undefined,
        }).then(function (res) {
          if (apiPath.indexOf('/api/menu/') !== -1 && res.ok) {
            return res.json().then(function (d) {
              if (d && d.ok && d.menu && Array.isArray(d.menu.items)) {
                d.menu.items = d.menu.items.map(function (it) {
                  return Object.assign({}, it, { image_url: resolveMenuItemImage(it) });
                });
              }
              return makeJsonResponse(d, res.status).then(function (wrapped) {
                return wrapped;
              });
            });
          }
          return res;
        });
      });
    }

    function getSavedEpoch() {
      return String(localStorage.getItem(STORAGE_EPOCH) || '').trim();
    }

    function applyStationEpoch(newEpoch) {
      var nextEp = String(newEpoch || '').trim();
      if (!nextEp) return;
      var prevEp = getSavedEpoch();
      if (prevEp && prevEp !== nextEp) {
        saveOrdersList([]);
        try {
          localStorage.removeItem('fs_customer_order_nums_v2_' + uidSuffix);
          localStorage.removeItem('fs_customer_tracked_num_v2_' + uidSuffix);
        } catch (_err) {}
      }
      localStorage.setItem(STORAGE_EPOCH, nextEp);
    }

    function fetchLiveTrackerFromCloud() {
      if (!hasFirestoreCloud()) {
        return Promise.resolve(null);
      }
      return firestoreFetch('/station_config/live_tracker', { method: 'GET' })
        .then(function (res) {
          if (!res.ok || !res.json || !res.json.fields) return null;
          var data = decodeFsFields(res.json.fields);
          if (data.station_epoch) applyStationEpoch(data.station_epoch);
          var list = Array.isArray(data.orders) ? data.orders : [];
          var byNumber = {};
          var byDocId = {};
          list.forEach(function (ord) {
            var numKey = Number(ord.order_number);
            if (numKey) byNumber[numKey] = ord;
            if (ord.cloud_doc_id) byDocId[ord.cloud_doc_id] = ord;
          });
          return {
            station_epoch: String(data.station_epoch || ''),
            orders: list,
            byNumber: byNumber,
            byDocId: byDocId,
          };
        })
        .catch(function () {
          return null;
        });
    }

    function syncLiveMenuFromCloud() {
      if (!hasFirestoreCloud()) {
        return Promise.resolve(getLocalMenuPayload());
      }
      return firestoreFetch('/station_config/live_menu', { method: 'GET' })
        .then(function (res) {
          if (!res.ok || !res.json || !res.json.fields) {
            return getLocalMenuPayload();
          }
          var payload = decodeFsFields(res.json.fields);
          if (payload.station_epoch) applyStationEpoch(payload.station_epoch);
          if (Array.isArray(payload.items) && payload.items.length) {
            var normalized = payload.items.map(function (it) {
              return Object.assign({}, it, {
                image_url: resolveMenuItemImage(it),
              });
            });
            localStorage.setItem(STORAGE_MENU, JSON.stringify(normalized));
            if (payload.next_order_number) {
              localStorage.setItem(STORAGE_NEXT_NUM, String(payload.next_order_number));
            }
            return {
              mode: 'cloud_live',
              kitchen_status: payload.kitchen_status || 'Kitchen Open • Live POS Sync',
              preparing_count: Number(payload.preparing_count || 0),
              next_order_number: Number(payload.next_order_number || localStorage.getItem(STORAGE_NEXT_NUM) || 114),
              items: normalized,
            };
          }
          return getLocalMenuPayload();
        })
        .catch(function () {
          return getLocalMenuPayload();
        });
    }

    function overlayLiveTrackerOrder(baseOrd, posOrd, canCancelOverride) {
      var merged = Object.assign({}, baseOrd || {}, {
        order_number: Number(posOrd.order_number),
        cloud_doc_id: posOrd.cloud_doc_id || (baseOrd && baseOrd.cloud_doc_id) || '',
        station_epoch: posOrd.station_epoch || (baseOrd && baseOrd.station_epoch) || getSavedEpoch(),
        source: posOrd.source || (baseOrd && baseOrd.source) || 'Counter POS',
        order_type: posOrd.order_type || (baseOrd && baseOrd.order_type) || 'Takeaway / Parcel',
        customer_name: posOrd.customer_name || (baseOrd && baseOrd.customer_name) || 'Customer',
        payment_method: posOrd.payment_method || (baseOrd && baseOrd.payment_method) || 'Cash on Delivery',
        order_date: posOrd.order_date || (baseOrd && baseOrd.order_date) || todayIso(),
        time_label: posOrd.time_label || (baseOrd && baseOrd.time_label) || nowTimeLabel(),
        subtotal: Number(posOrd.subtotal !== undefined ? posOrd.subtotal : (baseOrd && baseOrd.subtotal) || 0),
        gst: Number(posOrd.gst !== undefined ? posOrd.gst : (baseOrd && baseOrd.gst) || 0),
        total: Number(posOrd.total !== undefined ? posOrd.total : (baseOrd && baseOrd.total) || 0),
        status: posOrd.status,
        tracker_step: Number(posOrd.tracker_step || 1),
        pos_synced: true,
        items: Array.isArray(posOrd.items) && posOrd.items.length ? posOrd.items : ((baseOrd && baseOrd.items) || []),
        customizations_summary:
          posOrd.customizations_summary !== undefined
            ? posOrd.customizations_summary
            : (baseOrd && baseOrd.customizations_summary) || '',
        created_at_iso: (baseOrd && baseOrd.created_at_iso) || posOrd.created_at_iso || '',
      });
      if (canCancelOverride !== undefined) {
        merged.can_cancel = canCancelOverride;
      }
      return formatOrder(merged);
    }

    function mergeCloudOrdersIntoLocal(cloudDocs, liveTracker) {
      var local = getOrdersList();
      var liveEpoch = (liveTracker && liveTracker.station_epoch) || getSavedEpoch();
      var hasTrackerSnapshot = Boolean(liveTracker && Array.isArray(liveTracker.orders) && liveTracker.orders.length > 0);
      var byDocId = {};
      var merged = [];

      cloudDocs.forEach(function (cd) {
        if (liveEpoch && cd.station_epoch && cd.station_epoch !== liveEpoch) {
          return;
        }
        var docId = cd.cloud_doc_id || '';
        if (hasTrackerSnapshot && cd.pos_synced) {
          var livePosMatch = docId ? liveTracker.byDocId[docId] : null;
          if (livePosMatch) {
            if (docId) byDocId[docId] = true;
            merged.push(overlayLiveTrackerOrder(Object.assign({ customer_uid: authUser.uid }, cd), livePosMatch, livePosMatch.status === 'Preparing'));
            return;
          }
          // Pre-reset legacy doc missing from current POS DB snapshot -> drop to prevent stale #117 collisions
          if (!cd.station_epoch || liveTracker.orders.length < 80 || liveTracker.byNumber[Number(cd.order_number)]) {
            return;
          }
        }
        if (docId) byDocId[docId] = true;
        merged.push(formatOrder(Object.assign({ customer_uid: authUser.uid }, cd)));
      });

      local.forEach(function (lo) {
        if (lo.customer_uid && lo.customer_uid !== authUser.uid) return;
        if (!lo.cloud_doc_id && hasFirestoreCloud()) return;
        if (liveEpoch && lo.station_epoch && lo.station_epoch !== liveEpoch) return;
        if (lo.cloud_doc_id && !byDocId[lo.cloud_doc_id] && !lo.pos_synced) {
          merged.push(formatOrder(lo));
        }
      });

      merged.sort(function (a, b) {
        var cmpTime = String(b.created_at_iso || '').localeCompare(String(a.created_at_iso || ''));
        if (cmpTime !== 0) return cmpTime;
        return Number(b.order_number || 0) - Number(a.order_number || 0);
      });
      saveOrdersList(merged.slice(0, 50));
      return merged;
    }

    function fetchCloudOrdersForUser() {
      if (!hasFirestoreCloud()) {
        return Promise.resolve(getOrdersList());
      }
      var queryBody = {
        structuredQuery: {
          from: [{ collectionId: 'customer_orders' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'customer_uid' },
              op: 'EQUAL',
              value: encodeFsValue(authUser.uid),
            },
          },
          limit: 60,
        },
      };
      return Promise.all([
        firestoreFetch(':runQuery', {
          method: 'POST',
          body: JSON.stringify(queryBody),
        }).catch(function () {
          return { ok: false, json: null };
        }),
        fetchLiveTrackerFromCloud(),
      ])
        .then(function (pair) {
          var res = pair[0];
          var liveTracker = pair[1];
          if (!res || !res.ok || !Array.isArray(res.json)) {
            return getOrdersList();
          }
          var docs = [];
          res.json.forEach(function (row) {
            if (row && row.document && row.document.fields) {
              var parsed = decodeFsFields(row.document.fields);
              if (!parsed.cloud_doc_id && row.document.name) {
                var parts = row.document.name.split('/');
                parsed.cloud_doc_id = parts[parts.length - 1];
              }
              docs.push(parsed);
            }
          });
          return mergeCloudOrdersIntoLocal(docs, liveTracker);
        })
        .catch(function () {
          return getOrdersList();
        });
    }

    function findLocalOrderByNumber(orderNum) {
      var list = getOrdersList();
      for (var i = 0; i < list.length; i++) {
        if (Number(list[i].order_number) === Number(orderNum)) {
          return { list: list, idx: i, order: list[i] };
        }
      }
      for (var j = 0; j < list.length; j++) {
        if (!list[j].pos_synced && Number(list[j].provisional_number) === Number(orderNum)) {
          return { list: list, idx: j, order: list[j] };
        }
      }
      return { list: list, idx: -1, order: null };
    }

    function restoreLocalMenuForItems(items) {
      var menuNow = JSON.parse(localStorage.getItem(STORAGE_MENU) || '[]');
      var mById = {};
      menuNow.forEach(function (m) {
        mById[m.id] = m;
      });
      (items || []).forEach(function (it) {
        var q = Number(it.quantity || 0);
        if (it.menu_item_id && mById[it.menu_item_id] && q > 0) {
          mById[it.menu_item_id].available_qty = Number(mById[it.menu_item_id].available_qty || 0) + q;
        }
      });
      localStorage.setItem(STORAGE_MENU, JSON.stringify(menuNow));
    }

    function placeOrderCloudOrLocal(body) {
      var custName = String(body.customer_name || '').trim();
      if (!custName) {
        return makeJsonResponse({ ok: false, error: 'Please enter your name so we can call out your order token.' }, 400);
      }
      var itemsReq = body.items || [];
      if (!itemsReq.length) {
        return makeJsonResponse({ ok: false, error: 'Your cart is empty. Add at least one Frankie to order.' }, 400);
      }

      var menuItems = JSON.parse(localStorage.getItem(STORAGE_MENU) || '[]');
      var byId = {};
      menuItems.forEach(function (m) {
        byId[m.id] = m;
      });

      var neededById = {};
      itemsReq.forEach(function (r) {
        var q = Number(r.quantity || 0);
        if (q > 0) neededById[r.menu_item_id] = (neededById[r.menu_item_id] || 0) + q;
      });

      for (var mid in neededById) {
        var m = byId[mid];
        if (!m) return makeJsonResponse({ ok: false, error: 'Selected Frankie unavailable.' }, 400);
        if (Number(m.available_qty || 0) < neededById[mid]) {
          return makeJsonResponse({ ok: false, error: 'Only ' + m.available_qty + ' left for ' + m.name + '.' }, 400);
        }
      }

      var subtotal = 0;
      var lineItems = [];
      itemsReq.forEach(function (r) {
        var q = Number(r.quantity || 0);
        if (q <= 0) return;
        var item = byId[r.menu_item_id];
        var lineTotal = Number(item.selling_price) * q;
        subtotal += lineTotal;
        lineItems.push({
          menu_item_id: item.id,
          frankie_name: item.name,
          unit_price: Number(item.selling_price),
          quantity: q,
          spice_level: r.spice_level || 'Medium',
          custom_note: r.custom_note || '',
          line_total: lineTotal,
        });
      });

      var gst = Math.round(subtotal * 0.05);
      var orders = getOrdersList();
      var nextNum = Number(localStorage.getItem(STORAGE_NEXT_NUM) || '114');
      var docId = 'app_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);

      var rawOrder = {
        cloud_doc_id: docId,
        station_epoch: getSavedEpoch(),
        customer_uid: authUser.uid,
        customer_email: authUser.email || '',
        order_number: nextNum,
        provisional_number: nextNum,
        order_type: body.order_type || 'Takeaway / Parcel',
        customer_name: custName,
        customer_phone: body.customer_phone || '',
        table_or_note: body.table_or_note || '',
        payment_method: body.payment_method || 'Cash on Delivery',
        order_date: todayIso(),
        time_label: nowTimeLabel(),
        subtotal: subtotal,
        gst: gst,
        total: subtotal + gst,
        status: 'Preparing',
        tracker_step: 1,
        pos_synced: false,
        cancel_requested: false,
        cancel_rejected: false,
        items: lineItems,
        created_at_iso: new Date().toISOString(),
      };

      function commitLocalOrder(finalRaw) {
        for (var k in neededById) {
          byId[k].available_qty = Math.max(0, Number(byId[k].available_qty || 0) - neededById[k]);
        }
        localStorage.setItem(STORAGE_MENU, JSON.stringify(menuItems));
        var fmtOrd = formatOrder(finalRaw);
        orders = getOrdersList().filter(function (o) {
          return (!fmtOrd.cloud_doc_id || o.cloud_doc_id !== fmtOrd.cloud_doc_id) && o.order_number !== fmtOrd.order_number;
        });
        orders.unshift(fmtOrd);
        saveOrdersList(orders);
        localStorage.setItem(STORAGE_NEXT_NUM, String(Math.max(nextNum + 1, fmtOrd.order_number + 1)));
        return makeJsonResponse({ ok: true, order: fmtOrd, menu: getLocalMenuPayload() }, 200);
      }

      if (!hasFirestoreCloud()) {
        return commitLocalOrder(rawOrder);
      }

      return firestoreFetch('/customer_orders?documentId=' + encodeURIComponent(docId), {
        method: 'POST',
        body: JSON.stringify({ fields: encodeFsValue(rawOrder).mapValue.fields }),
      })
        .then(function (createRes) {
          if (!createRes.ok) {
            return commitLocalOrder(rawOrder);
          }

          // Give live POS laptop up to ~2.4s to sync & stamp official order_number
          function pollSynced(attemptsLeft) {
            if (attemptsLeft <= 0) {
              return commitLocalOrder(rawOrder);
            }
            return delayMs(800).then(function () {
              return firestoreFetch('/customer_orders/' + encodeURIComponent(docId), { method: 'GET' });
            }).then(function (getRes) {
              if (getRes.ok && getRes.json && getRes.json.fields) {
                var fresh = decodeFsFields(getRes.json.fields);
                fresh.cloud_doc_id = fresh.cloud_doc_id || docId;
                if (fresh.pos_synced) {
                  if (fresh.status === 'Cancelled' && fresh.cancel_reason) {
                    return makeJsonResponse({ ok: false, error: fresh.cancel_reason }, 400);
                  }
                  return commitLocalOrder(fresh);
                }
              }
              return pollSynced(attemptsLeft - 1);
            });
          }

          return pollSynced(3);
        })
        .catch(function () {
          return commitLocalOrder(rawOrder);
        });
    }

    function cancelOrderCloudOrLocal(cancelNum) {
      var foundInfo = findLocalOrderByNumber(cancelNum);
      if (foundInfo.idx === -1) {
        return makeJsonResponse({ ok: false, code: 'not_found', error: 'Order #' + cancelNum + ' was not found.' }, 404);
      }
      var targetOrd = foundInfo.order;
      if (targetOrd.status === 'Cancelled') {
        return makeJsonResponse({ ok: false, code: 'already_cancelled', error: 'Order #' + cancelNum + ' is already cancelled.', order: targetOrd }, 400);
      }
      if (targetOrd.status === 'Completed') {
        return makeJsonResponse({ ok: false, code: 'order_completed', error: 'Order is already completed', order: targetOrd }, 409);
      }

      function applyLocalCancel(updatedFields) {
        var updatedOrd = formatOrder(Object.assign({}, targetOrd, updatedFields || {}, { status: 'Cancelled' }));
        var curList = getOrdersList();
        var i2 = curList.findIndex(function (o) {
          return (updatedOrd.cloud_doc_id && o.cloud_doc_id === updatedOrd.cloud_doc_id) || Number(o.order_number) === Number(cancelNum);
        });
        if (i2 >= 0) curList[i2] = updatedOrd;
        saveOrdersList(curList);
        return makeJsonResponse({ ok: true, order: updatedOrd, menu: getLocalMenuPayload() }, 200);
      }

      if (!targetOrd.cloud_doc_id || !hasFirestoreCloud()) {
        return applyLocalCancel({});
      }

      var docPath = '/customer_orders/' + encodeURIComponent(targetOrd.cloud_doc_id);
      return firestoreFetch(docPath, { method: 'GET' })
        .then(function (getRes) {
          if (!getRes.ok || !getRes.json || !getRes.json.fields) {
            return applyLocalCancel({});
          }
          var live = decodeFsFields(getRes.json.fields);
          live.cloud_doc_id = targetOrd.cloud_doc_id;
          if (live.status === 'Cancelled') {
            return applyLocalCancel(live);
          }
          if (live.status === 'Completed') {
            var compFmt = formatOrder(live);
            var cur = getOrdersList();
            cur[foundInfo.idx] = compFmt;
            saveOrdersList(cur);
            return makeJsonResponse({ ok: false, code: 'order_completed', error: 'Order is already completed', order: compFmt }, 409);
          }
          if (!live.pos_synced) {
            return firestoreFetch(docPath + '?updateMask.fieldPaths=status', {
              method: 'PATCH',
              body: JSON.stringify({ fields: encodeFsValue({ status: 'Cancelled' }).mapValue.fields }),
            }).then(function (patchRes) {
              if (!patchRes.ok) {
                throw new Error('Could not cancel order #' + cancelNum);
              }
              return applyLocalCancel(Object.assign({}, live, { status: 'Cancelled', cancel_requested: false }));
            });
          }

          return firestoreFetch(
            docPath + '?updateMask.fieldPaths=cancel_requested&updateMask.fieldPaths=cancel_requested_at&updateMask.fieldPaths=status',
            {
              method: 'PATCH',
              body: JSON.stringify({
                fields: encodeFsValue({
                  cancel_requested: true,
                  cancel_requested_at: new Date().toISOString(),
                  status: 'Cancelled',
                }).mapValue.fields,
              }),
            }
          ).then(function (patchRes) {
            if (!patchRes.ok) {
              return firestoreFetch(docPath, { method: 'GET' }).then(function (recheck) {
                if (recheck.ok && recheck.json && recheck.json.fields) {
                  var latest = decodeFsFields(recheck.json.fields);
                  latest.cloud_doc_id = targetOrd.cloud_doc_id;
                  if (latest.status === 'Cancelled') return applyLocalCancel(latest);
                  if (latest.status === 'Completed') {
                    var latestFmt = formatOrder(latest);
                    var cur = getOrdersList();
                    cur[foundInfo.idx] = latestFmt;
                    saveOrdersList(cur);
                    return makeJsonResponse({ ok: false, code: 'order_completed', error: 'Order is already completed', order: latestFmt }, 409);
                  }
                }
                throw new Error('Could not cancel order #' + cancelNum);
              });
            }

            function waitCancelAck(attemptsLeft) {
              if (attemptsLeft <= 0) {
                return applyLocalCancel(Object.assign({}, live, { status: 'Cancelled', cancel_requested: true }));
              }
              return delayMs(700).then(function () {
                return firestoreFetch(docPath, { method: 'GET' });
              }).then(function (ackRes) {
                if (ackRes.ok && ackRes.json && ackRes.json.fields) {
                  var ack = decodeFsFields(ackRes.json.fields);
                  ack.cloud_doc_id = targetOrd.cloud_doc_id;
                  if (ack.cancel_rejected || ack.status === 'Completed') {
                    var rejFmt = formatOrder(ack);
                    var cur = getOrdersList();
                    cur[foundInfo.idx] = rejFmt;
                    saveOrdersList(cur);
                    return makeJsonResponse({ ok: false, code: 'order_completed', error: 'Order is already completed', order: rejFmt }, 409);
                  }
                  if (ack.status === 'Cancelled' && !ack.cancel_requested) {
                    return applyLocalCancel(ack);
                  }
                }
                return waitCancelAck(attemptsLeft - 1);
              });
            }
            return waitCancelAck(4);
          });
        })
        .catch(function (err) {
          return makeJsonResponse({ ok: false, code: 'cancel_failed', error: (err && err.message) || 'Could not cancel order #' + cancelNum }, 500);
        });
    }

    function submitFeedbackCloudOrLocal(body) {
      var rawRating = Number(body && body.rating);
      var rating = Number.isFinite(rawRating) ? Math.max(1, Math.min(5, Math.round(rawRating))) : 5;
      var rawOrd = Number((body && body.order_number) || 0);
      var ordNum = Number.isFinite(rawOrd) && rawOrd > 0 ? Math.round(rawOrd) : 0;
      var docId = String((body && body.client_feedback_id) || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
      if (!docId) {
        docId = 'fb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      }

      var rawFb = {
        cloud_doc_id: docId,
        station_epoch: getSavedEpoch(),
        customer_uid: authUser.uid,
        customer_name: String((body && body.customer_name) || authUser.name || 'Customer').trim().slice(0, 120) || 'Customer',
        customer_phone: String((body && body.customer_phone) || '').trim().slice(0, 30),
        customer_email: String((body && body.customer_email) || authUser.email || '').trim().slice(0, 120),
        rating: rating,
        comment: String((body && body.comment) || '').trim().slice(0, 500) || 'Great Frankie & fast service!',
        order_number: ordNum,
        source: String((body && body.source) || 'Customer App').trim().slice(0, 40) || 'Customer App',
        date_label: String((body && body.date_label) || '').trim().slice(0, 40),
        pos_synced: false,
        created_at_iso: new Date().toISOString(),
      };

      if (!hasFirestoreCloud()) {
        return makeJsonResponse({ ok: true, synced: false, local_only: true, feedback: rawFb }, 200);
      }

      return firestoreFetch('/customer_feedback?documentId=' + encodeURIComponent(docId), {
        method: 'POST',
        body: JSON.stringify({ fields: encodeFsValue(rawFb).mapValue.fields }),
      })
        .then(function (res) {
          if (!res.ok) {
            return makeJsonResponse({ ok: false, synced: false, error: 'Could not sync feedback yet' }, res.status || 503);
          }
          return makeJsonResponse({ ok: true, synced: true, feedback: rawFb }, 200);
        })
        .catch(function () {
          return makeJsonResponse({ ok: false, synced: false, error: 'Network unavailable' }, 503);
        });
    }

    function parseTrackNumFromLocation() {
      var locUrl = String(window.location.pathname || '') + String(window.location.search || '');
      var pathM = locUrl.match(/\/(?:orders\/(\d+)\/track|track\/(\d+))/i);
      if (pathM) return Number(pathM[1] || pathM[2]);
      try {
        var sp = new URLSearchParams(window.location.search || '');
        var qNum = sp.get('track') || sp.get('order');
        if (qNum && /^\d+$/.test(qNum.trim())) return Number(qNum.trim());
      } catch (_e) {}
      try {
        var pend = sessionStorage.getItem('fs_pending_deep_link') || '';
        var pm = pend.match(/\/(?:orders\/(\d+)\/track|track\/(\d+))|[?&](?:track|order)=(\d+)/i);
        if (pm) return Number(pm[1] || pm[2] || pm[3]);
      } catch (_e2) {}
      return 0;
    }

    var bootTrackNum = parseTrackNumFromLocation();
    var initialOrders = getOrdersList();
    var trackedInitial = bootTrackNum
      ? initialOrders.find(function (o) {
          return Number(o.order_number) === bootTrackNum || Number(o.provisional_number) === bootTrackNum;
        }) || null
      : null;

    writeBootTag('initial-menu-data', getLocalMenuPayload());
    writeBootTag('initial-orders-data', initialOrders);
    writeBootTag('initial-tab-data', bootTrackNum ? 'track' : 'menu');
    writeBootTag('initial-tracked-data', trackedInitial);
    writeBootTag('initial-user-data', {
      authenticated: true,
      uid: authUser.uid || '',
      name: authUser.name || 'Customer',
      email: authUser.email || '',
      role: authUser.role || 'customer',
      role_label: authUser.role_label || 'Verified Member',
    });

    window.fetch = function (url, fetchOpts) {
      var urlStr = String(url || '');
      var serverBase = getServerBaseUrl();

      if (serverBase && urlStr.indexOf('/api/') === 0) {
        return directServerFetch(urlStr, fetchOpts);
      }

      if (urlStr.indexOf('/api/menu/') !== -1) {
        return syncLiveMenuFromCloud().then(function (menuData) {
          return makeJsonResponse({ ok: true, menu: menuData }, 200);
        });
      }

      if (urlStr.indexOf('/api/orders/place/') !== -1) {
        try {
          var body = JSON.parse((fetchOpts && fetchOpts.body) || '{}');
          return placeOrderCloudOrLocal(body);
        } catch (_err) {
          return makeJsonResponse({ ok: false, error: 'Could not process order.' }, 400);
        }
      }

      if (urlStr.indexOf('/api/feedback/') !== -1) {
        try {
          var fbBody = JSON.parse((fetchOpts && fetchOpts.body) || '{}');
          return submitFeedbackCloudOrLocal(fbBody);
        } catch (_fbErr) {
          return makeJsonResponse({ ok: false, error: 'Could not process feedback.' }, 400);
        }
      }

      if (urlStr.indexOf('/api/orders/lookup/') !== -1) {
        var qMatch = urlStr.match(/[?&]q=([^&]*)/);
        var qVal = qMatch ? decodeURIComponent(qMatch[1]).trim().toLowerCase() : '';
        return fetchCloudOrdersForUser().then(function (all) {
          var filtered = !qVal
            ? all
            : all.filter(function (o) {
                return (
                  String(o.order_number) === qVal.replace(/^#/, '') ||
                  (o.customer_name || '').toLowerCase().indexOf(qVal) !== -1 ||
                  (o.customer_phone || '').indexOf(qVal) !== -1
                );
              });
          return makeJsonResponse({ ok: true, orders: filtered }, 200);
        });
      }

      var cancelMatch = urlStr.match(/\/api\/orders\/(\d+)\/cancel\/?/);
      if (cancelMatch) {
        return cancelOrderCloudOrLocal(Number(cancelMatch[1]));
      }

      var detailMatch = urlStr.match(/\/api\/orders\/(\d+)\/?/);
      if (detailMatch) {
        var targetNum = Number(detailMatch[1]);
        var hit = findLocalOrderByNumber(targetNum);

        if (!hasFirestoreCloud()) {
          if (hit.order) return makeJsonResponse({ ok: true, order: hit.order }, 200);
          return makeJsonResponse({ ok: false, error: 'Order #' + targetNum + ' was not found.' }, 404);
        }

        return (function () {
          // If the user has an unsynced pending order with this provisional number, check its own doc first
          var checkUnsyncedFirst =
            hit.order && hit.order.cloud_doc_id && !hit.order.pos_synced
              ? firestoreFetch('/customer_orders/' + encodeURIComponent(hit.order.cloud_doc_id), { method: 'GET' })
                  .then(function (r) {
                    if (r.ok && r.json && r.json.fields) {
                      var f = decodeFsFields(r.json.fields);
                      f.cloud_doc_id = hit.order.cloud_doc_id;
                      return f;
                    }
                    return null;
                  })
                  .catch(function () {
                    return null;
                  })
              : Promise.resolve(null);

          return Promise.all([checkUnsyncedFirst, fetchLiveTrackerFromCloud()]).then(function (pair) {
            var unsyncedFresh = pair[0];
            var liveTracker = pair[1];
            var effectiveNum =
              unsyncedFresh && unsyncedFresh.pos_synced && Number(unsyncedFresh.order_number)
                ? Number(unsyncedFresh.order_number)
                : targetNum;

            // 1. Prefer live POS tracker snapshot whenever POS has pushed it
            var posOrd =
              (liveTracker && unsyncedFresh && unsyncedFresh.cloud_doc_id && liveTracker.byDocId[unsyncedFresh.cloud_doc_id]) ||
              (liveTracker && liveTracker.byNumber[effectiveNum]) ||
              null;

            if (posOrd) {
              if (posOrd.cloud_doc_id) {
                return firestoreFetch('/customer_orders/' + encodeURIComponent(posOrd.cloud_doc_id), { method: 'GET' })
                  .then(function (ownerRes) {
                    if (ownerRes.ok && ownerRes.json && ownerRes.json.fields) {
                      var ownData = decodeFsFields(ownerRes.json.fields);
                      ownData.cloud_doc_id = posOrd.cloud_doc_id;
                      var fmtOwn = overlayLiveTrackerOrder(
                        ownData,
                        posOrd,
                        posOrd.status === 'Preparing' && (!ownData.customer_uid || ownData.customer_uid === authUser.uid)
                      );
                      var curList = getOrdersList().filter(function (o) {
                        return o.cloud_doc_id !== fmtOwn.cloud_doc_id && Number(o.order_number) !== Number(fmtOwn.order_number);
                      });
                      curList.unshift(fmtOwn);
                      saveOrdersList(curList.slice(0, 50));
                      return makeJsonResponse({ ok: true, order: fmtOwn }, 200);
                    }
                    return makeJsonResponse({ ok: true, order: overlayLiveTrackerOrder({}, posOrd, false) }, 200);
                  })
                  .catch(function () {
                    var localFallback =
                      hit.order && hit.order.cloud_doc_id === posOrd.cloud_doc_id ? hit.order : {};
                    return makeJsonResponse(
                      { ok: true, order: overlayLiveTrackerOrder(localFallback, posOrd, Boolean(localFallback.cloud_doc_id)) },
                      200
                    );
                  });
              }
              return makeJsonResponse({ ok: true, order: overlayLiveTrackerOrder({}, posOrd, false) }, 200);
            }

            // 2. Pending unsynced order placed moments ago before POS pushed live_tracker
            if (unsyncedFresh) {
              var fmtFresh = formatOrder(Object.assign({}, hit.order, unsyncedFresh));
              var listNow = getOrdersList();
              if (hit.idx >= 0) listNow[hit.idx] = fmtFresh;
              saveOrdersList(listNow);
              return makeJsonResponse({ ok: true, order: fmtFresh }, 200);
            }

            // 3. Reconcile full user orders from Firestore and search by exact order_number
            return fetchCloudOrdersForUser().then(function (allNow) {
              var found =
                allNow.find(function (o) {
                  return Number(o.order_number) === targetNum;
                }) ||
                allNow.find(function (o) {
                  return !o.pos_synced && Number(o.provisional_number) === targetNum;
                });
              if (!found && hit.order) {
                found = hit.order;
              }
              if (!found) {
                return makeJsonResponse({ ok: false, error: 'Order #' + targetNum + ' was not found.' }, 404);
              }
              return makeJsonResponse({ ok: true, order: found }, 200);
            });
          });
        })();
      }

      return nativeFetch ? nativeFetch(url, fetchOpts) : Promise.reject(new Error('Unsupported request'));
    };

    if (typeof opts.extraDomInit === 'function') {
      document.addEventListener('DOMContentLoaded', function () {
        opts.extraDomInit({
          clearAuthStorage: clearAuthStorage,
          customServerKey: CUSTOM_SERVER_KEY,
        });
      });
    }
  }

  window.FrankieCloudBridge = {
    mount: mount,
  };
})();
