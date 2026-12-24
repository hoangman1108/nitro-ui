
#include "hermes/VM/static_h.h"

#include <stdlib.h>

#include <NitroLayout/Layout.h>
#include <ffigen_nitroLayout_adapters.h>


static uint32_t unit_index;
static inline SHSymbolID* get_symbols(SHUnit *);
static inline SHWritePropertyCacheEntry* get_write_prop_cache(SHUnit *);
static inline SHReadPropertyCacheEntry* get_read_prop_cache(SHUnit *);
static inline SHPrivateNameCacheEntry* get_private_name_cache(SHUnit *);
static const SHSrcLoc s_source_locations[];
static SHNativeFuncInfo s_function_info_table[];
static SHLegacyValue _0_global(SHRuntime *shr);
static SHLegacyValue _1_Array(SHRuntime *shr);
static SHLegacyValue _2_Array_1_(SHRuntime *shr);
static SHLegacyValue _3_Array_2_(SHRuntime *shr);
static SHLegacyValue _4_Symbol(SHRuntime *shr);
static SHLegacyValue _5_Object(SHRuntime *shr);
static SHLegacyValue _6_call_0(SHRuntime *shr);
static SHLegacyValue _7_call_1(SHRuntime *shr);
static SHLegacyValue _8_call_2(SHRuntime *shr);
static SHLegacyValue _9_call_3(SHRuntime *shr);
static SHLegacyValue _10_call_4(SHRuntime *shr);
static SHLegacyValue _11_call_5(SHRuntime *shr);
static SHLegacyValue _12_call_6(SHRuntime *shr);
static SHLegacyValue _13_call_7(SHRuntime *shr);
static SHLegacyValue _14_call_8(SHRuntime *shr);
static SHLegacyValue _15_call_9(SHRuntime *shr);
static SHLegacyValue _16_call_10(SHRuntime *shr);
static SHLegacyValue _17_call_11(SHRuntime *shr);
static SHLegacyValue _18_call_12(SHRuntime *shr);
static SHLegacyValue _19_call_13(SHRuntime *shr);
static SHLegacyValue _20_call_14(SHRuntime *shr);
static SHLegacyValue _21_call_15(SHRuntime *shr);
static SHLegacyValue _22_call_16(SHRuntime *shr);
static SHLegacyValue _23_call_17(SHRuntime *shr);
static SHLegacyValue _24_call_18(SHRuntime *shr);
static SHLegacyValue _25_call_19(SHRuntime *shr);
static SHLegacyValue _26_call_20(SHRuntime *shr);
static SHLegacyValue _27_call_21(SHRuntime *shr);
static SHLegacyValue _28_call_22(SHRuntime *shr);
static SHLegacyValue _29_call_23(SHRuntime *shr);
static SHLegacyValue _30_call_24(SHRuntime *shr);
static SHLegacyValue _31_call_25(SHRuntime *shr);
static SHLegacyValue _32_call_26(SHRuntime *shr);
static SHLegacyValue _33_call_27(SHRuntime *shr);
static SHLegacyValue _34_call_28(SHRuntime *shr);
static SHLegacyValue _35_call_29(SHRuntime *shr);
static SHLegacyValue _36_call_30(SHRuntime *shr);
static SHLegacyValue _37_call_31(SHRuntime *shr);
static SHLegacyValue _38_call_32(SHRuntime *shr);
static SHLegacyValue _39_call_33(SHRuntime *shr);
static SHLegacyValue _40_call_34(SHRuntime *shr);
// Generated/native.ts:3:1
static SHLegacyValue _0_global(SHRuntime *shr) {
  _SH_MODEL();
  struct {
    SHLocals head;
    SHLegacyValue t0;
    SHLegacyValue t1;
    SHLegacyValue t2;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =3;
  SHUnit *shUnit = shr->units[unit_index];
  locals.t0 = _sh_ljs_undefined();
  locals.t1 = _sh_ljs_undefined();
  locals.t2 = _sh_ljs_undefined();
  SHLegacyValue np0 = _sh_ljs_undefined();

L0:
  ;
  np0 = _sh_ljs_null();
  locals.t0 = _sh_ljs_new_object_with_parent(shr, shUnit, &np0, 1);
  locals.t1 = locals.t0;
  locals.t0 = _sh_ljs_create_closure(shr, NULL, _1_Array, &s_function_info_table[1], shUnit);
  _sh_ljs_put_by_id_strict_rjs(shr, shUnit, &locals.t0, get_symbols(shUnit)[67] /*prototype*/, &locals.t1, get_write_prop_cache(shUnit) + 0);
  locals.t0 = _sh_ljs_new_object_with_parent(shr, shUnit, &np0, 1);
  locals.t1 = locals.t0;
  locals.t0 = _sh_ljs_create_closure(shr, NULL, _2_Array_1_, &s_function_info_table[2], shUnit);
  _sh_ljs_put_by_id_strict_rjs(shr, shUnit, &locals.t0, get_symbols(shUnit)[67] /*prototype*/, &locals.t1, get_write_prop_cache(shUnit) + 1);
  locals.t0 = _sh_ljs_new_object_with_parent(shr, shUnit, &np0, 1);
  locals.t1 = locals.t0;
  locals.t0 = _sh_ljs_create_closure(shr, NULL, _3_Array_2_, &s_function_info_table[3], shUnit);
  _sh_ljs_put_by_id_strict_rjs(shr, shUnit, &locals.t0, get_symbols(shUnit)[67] /*prototype*/, &locals.t1, get_write_prop_cache(shUnit) + 2);
  locals.t0 = _sh_ljs_new_object_with_parent(shr, shUnit, &np0, 1);
  locals.t1 = locals.t0;
  locals.t0 = _sh_ljs_create_closure(shr, NULL, _4_Symbol, &s_function_info_table[4], shUnit);
  _sh_ljs_put_by_id_strict_rjs(shr, shUnit, &locals.t0, get_symbols(shUnit)[67] /*prototype*/, &locals.t1, get_write_prop_cache(shUnit) + 3);
  locals.t0 = _sh_ljs_new_object_with_parent(shr, shUnit, &np0, 1);
  locals.t1 = locals.t0;
  locals.t0 = _sh_ljs_create_closure(shr, NULL, _5_Object, &s_function_info_table[5], shUnit);
  _sh_ljs_put_by_id_strict_rjs(shr, shUnit, &locals.t0, get_symbols(shUnit)[67] /*prototype*/, &locals.t1, get_write_prop_cache(shUnit) + 4);
  locals.t0 = _sh_ljs_get_global_object(shr);
  locals.t1 = _sh_ljs_try_get_by_id_rjs(shr,&locals.t0, get_symbols(shUnit)[68] /*globalThis*/, get_read_prop_cache(shUnit) + 0);
  np0 = _sh_ljs_undefined();
  locals.t0 = _sh_new_typed_object_with_buffer(shr, shUnit, &np0, 2, 0);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _6_call_0, &s_function_info_table[6], shUnit);
  _sh_prstore_object(shr, &locals.t0, 0, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _7_call_1, &s_function_info_table[7], shUnit);
  _sh_prstore_object(shr, &locals.t0, 1, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _8_call_2, &s_function_info_table[8], shUnit);
  _sh_prstore_object(shr, &locals.t0, 2, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _9_call_3, &s_function_info_table[9], shUnit);
  _sh_prstore_object(shr, &locals.t0, 3, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _10_call_4, &s_function_info_table[10], shUnit);
  _sh_prstore_object(shr, &locals.t0, 4, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _11_call_5, &s_function_info_table[11], shUnit);
  _sh_prstore_object(shr, &locals.t0, 5, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _12_call_6, &s_function_info_table[12], shUnit);
  _sh_prstore_object(shr, &locals.t0, 6, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _13_call_7, &s_function_info_table[13], shUnit);
  _sh_prstore_object(shr, &locals.t0, 7, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _14_call_8, &s_function_info_table[14], shUnit);
  _sh_prstore_object(shr, &locals.t0, 8, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _15_call_9, &s_function_info_table[15], shUnit);
  _sh_prstore_object(shr, &locals.t0, 9, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _16_call_10, &s_function_info_table[16], shUnit);
  _sh_prstore_object(shr, &locals.t0, 10, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _17_call_11, &s_function_info_table[17], shUnit);
  _sh_prstore_object(shr, &locals.t0, 11, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _18_call_12, &s_function_info_table[18], shUnit);
  _sh_prstore_object(shr, &locals.t0, 12, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _19_call_13, &s_function_info_table[19], shUnit);
  _sh_prstore_object(shr, &locals.t0, 13, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _20_call_14, &s_function_info_table[20], shUnit);
  _sh_prstore_object(shr, &locals.t0, 14, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _21_call_15, &s_function_info_table[21], shUnit);
  _sh_prstore_object(shr, &locals.t0, 15, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _22_call_16, &s_function_info_table[22], shUnit);
  _sh_prstore_object(shr, &locals.t0, 16, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _23_call_17, &s_function_info_table[23], shUnit);
  _sh_prstore_object(shr, &locals.t0, 17, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _24_call_18, &s_function_info_table[24], shUnit);
  _sh_prstore_object(shr, &locals.t0, 18, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _25_call_19, &s_function_info_table[25], shUnit);
  _sh_prstore_object(shr, &locals.t0, 19, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _26_call_20, &s_function_info_table[26], shUnit);
  _sh_prstore_object(shr, &locals.t0, 20, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _27_call_21, &s_function_info_table[27], shUnit);
  _sh_prstore_object(shr, &locals.t0, 21, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _28_call_22, &s_function_info_table[28], shUnit);
  _sh_prstore_object(shr, &locals.t0, 22, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _29_call_23, &s_function_info_table[29], shUnit);
  _sh_prstore_object(shr, &locals.t0, 23, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _30_call_24, &s_function_info_table[30], shUnit);
  _sh_prstore_object(shr, &locals.t0, 24, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _31_call_25, &s_function_info_table[31], shUnit);
  _sh_prstore_object(shr, &locals.t0, 25, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _32_call_26, &s_function_info_table[32], shUnit);
  _sh_prstore_object(shr, &locals.t0, 26, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _33_call_27, &s_function_info_table[33], shUnit);
  _sh_prstore_object(shr, &locals.t0, 27, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _34_call_28, &s_function_info_table[34], shUnit);
  _sh_prstore_object(shr, &locals.t0, 28, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _35_call_29, &s_function_info_table[35], shUnit);
  _sh_prstore_object(shr, &locals.t0, 29, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _36_call_30, &s_function_info_table[36], shUnit);
  _sh_prstore_object(shr, &locals.t0, 30, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _37_call_31, &s_function_info_table[37], shUnit);
  _sh_prstore_object(shr, &locals.t0, 31, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _38_call_32, &s_function_info_table[38], shUnit);
  _sh_prstore_object(shr, &locals.t0, 32, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _39_call_33, &s_function_info_table[39], shUnit);
  _sh_prstore_object(shr, &locals.t0, 33, &locals.t2);
  locals.t2 = _sh_ljs_create_closure(shr, NULL, _40_call_34, &s_function_info_table[40], shUnit);
  _sh_prstore_object(shr, &locals.t0, 34, &locals.t2);
  _sh_ljs_put_by_id_strict_rjs(shr, shUnit, &locals.t1, get_symbols(shUnit)[69] /*nitroLayout*/, &locals.t0, get_write_prop_cache(shUnit) + 5);
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// none:0,0
static SHLegacyValue _1_Array(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();

L0:
  ;
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// none:0,0
static SHLegacyValue _2_Array_1_(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();

L0:
  ;
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// none:0,0
static SHLegacyValue _3_Array_2_(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();

L0:
  ;
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// TypedLib:1035:14
static SHLegacyValue _4_Symbol(SHRuntime *shr) {
  struct {
    SHLocals head;
    SHLegacyValue t0;
    SHLegacyValue t1;
    SHLegacyValue t2;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 10);
  locals.head.count =3;
  SHUnit *shUnit = shr->units[unit_index];
  locals.t0 = _sh_ljs_undefined();
  locals.t1 = _sh_ljs_undefined();
  locals.t2 = _sh_ljs_undefined();
  if (_sh_ljs_is_undefined(frame[-6]))
    _sh_throw_type_error_ascii(shr, "Class constructor invoked without new");

L0:
  ;
  locals.t0 = _sh_ljs_get_global_object(shr);
  locals.t2 = _sh_ljs_try_get_by_id_rjs(shr,&locals.t0, get_symbols(shUnit)[70] /*TypeError*/, get_read_prop_cache(shUnit) + 1);
  locals.t1 = _sh_ljs_create_this(shr, &locals.t2, &locals.t2, get_read_prop_cache(shUnit) + 2, &shUnit->object_literal_class_cache[3]);
  frame[1] = _sh_ljs_get_string(shr, get_symbols(shUnit)[71] /*Symbol is not a cons...*/);
  frame[4] = locals.t2;
  frame[3] = locals.t2;
  frame[2] = locals.t1;
  locals.t0 = _sh_ljs_call(shr, frame, 1);
  locals.t0 = _sh_ljs_is_object(locals.t0) ? locals.t0 : locals.t1;
  _sh_throw(shr, locals.t0);
}
// none:0,0
static SHLegacyValue _5_Object(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();

L0:
  ;
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:10:3
static SHLegacyValue _6_call_0(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();

L0:
  ;
  np0 = _sh_ljs_native_pointer_or_throw(shr, NLNullNode());
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:18:3
static SHLegacyValue _7_call_1(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();

L0:
  ;
  np0 = _sh_ljs_param(frame, 1);
  np0 = _sh_ljs_native_pointer_or_throw(shr, NLNodeFromHandle(_sh_ljs_get_double(np0)));
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:26:3
static SHLegacyValue _8_call_2(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();

L0:
  ;
  np0 = _sh_ljs_param(frame, 1);
  np0 = _sh_ljs_native_pointer_or_throw(shr, NLParent(_sh_ljs_get_native_pointer(np0)));
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:34:3
static SHLegacyValue _9_call_3(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();

L0:
  ;
  np0 = _sh_ljs_param(frame, 1);
  np0 = _sh_ljs_native_pointer_or_throw(shr, NLFirstChild(_sh_ljs_get_native_pointer(np0)));
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:42:3
static SHLegacyValue _10_call_4(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();

L0:
  ;
  np0 = _sh_ljs_param(frame, 1);
  np0 = _sh_ljs_native_pointer_or_throw(shr, NLNextSibling(_sh_ljs_get_native_pointer(np0)));
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:50:3
static SHLegacyValue _11_call_5(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();

L0:
  ;
  np0 = _sh_ljs_param(frame, 1);
  np0 = _sh_ljs_double(_sh_to_double_uint64_or_throw(shr, NLChildCount(_sh_ljs_get_native_pointer(np0))));
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:58:3
static SHLegacyValue _12_call_6(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  NLAppendChild(_sh_ljs_get_native_pointer(np0), _sh_ljs_get_native_pointer(np1));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:66:3
static SHLegacyValue _13_call_7(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();

L0:
  ;
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  NLInsertBefore(_sh_ljs_get_native_pointer(np0), _sh_ljs_get_native_pointer(np1), _sh_ljs_get_native_pointer(np2));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:74:3
static SHLegacyValue _14_call_8(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  NLRemoveChild(_sh_ljs_get_native_pointer(np0), _sh_ljs_get_native_pointer(np1));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:82:3
static SHLegacyValue _15_call_9(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();

L0:
  ;
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  NLSolve(_sh_ljs_get_native_pointer(np0), (float)_sh_ljs_get_double(np1), (float)_sh_ljs_get_double(np2));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:90:3
static SHLegacyValue _16_call_10(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();

L0:
  ;
  np0 = _sh_ljs_param(frame, 1);
  NLApplyLayout(_sh_ljs_get_native_pointer(np0));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:98:3
static SHLegacyValue _17_call_11(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();

L0:
  ;
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetWidth(_sh_ljs_get_native_pointer(np0), (float)_sh_ljs_get_double(np1), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np2)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:106:3
static SHLegacyValue _18_call_12(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();

L0:
  ;
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetHeight(_sh_ljs_get_native_pointer(np0), (float)_sh_ljs_get_double(np1), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np2)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:114:3
static SHLegacyValue _19_call_13(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  NLSetFlexGrow(_sh_ljs_get_native_pointer(np0), (float)_sh_ljs_get_double(np1));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:122:3
static SHLegacyValue _20_call_14(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  NLSetFlexShrink(_sh_ljs_get_native_pointer(np0), (float)_sh_ljs_get_double(np1));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:130:3
static SHLegacyValue _21_call_15(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  NLSetFlexBasis(_sh_ljs_get_native_pointer(np0), (float)_sh_ljs_get_double(np1));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:138:3
static SHLegacyValue _22_call_16(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetFlexDirection(_sh_ljs_get_native_pointer(np0), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np1)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:146:3
static SHLegacyValue _23_call_17(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetFlexWrap(_sh_ljs_get_native_pointer(np0), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np1)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:154:3
static SHLegacyValue _24_call_18(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();

L0:
  ;
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetRowGap(_sh_ljs_get_native_pointer(np0), (float)_sh_ljs_get_double(np1), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np2)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:162:3
static SHLegacyValue _25_call_19(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();

L0:
  ;
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetColumnGap(_sh_ljs_get_native_pointer(np0), (float)_sh_ljs_get_double(np1), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np2)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:170:3
static SHLegacyValue _26_call_20(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetJustifyContent(_sh_ljs_get_native_pointer(np0), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np1)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:178:3
static SHLegacyValue _27_call_21(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetAlignItems(_sh_ljs_get_native_pointer(np0), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np1)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:186:3
static SHLegacyValue _28_call_22(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetAlignSelf(_sh_ljs_get_native_pointer(np0), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np1)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:194:3
static SHLegacyValue _29_call_23(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetPositionType(_sh_ljs_get_native_pointer(np0), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np1)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:202:3
static SHLegacyValue _30_call_24(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetOverflow(_sh_ljs_get_native_pointer(np0), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np1)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:210:3
static SHLegacyValue _31_call_25(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();
  SHLegacyValue np3 = _sh_ljs_undefined();

L0:
  ;
  np3 = _sh_ljs_param(frame, 4);
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetInset(_sh_ljs_get_native_pointer(np0), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np1)), (float)_sh_ljs_get_double(np2), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np3)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:218:3
static SHLegacyValue _32_call_26(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();
  SHLegacyValue np3 = _sh_ljs_undefined();

L0:
  ;
  np3 = _sh_ljs_param(frame, 4);
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetMargin(_sh_ljs_get_native_pointer(np0), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np1)), (float)_sh_ljs_get_double(np2), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np3)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:226:3
static SHLegacyValue _33_call_27(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();
  SHLegacyValue np3 = _sh_ljs_undefined();

L0:
  ;
  np3 = _sh_ljs_param(frame, 4);
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetPadding(_sh_ljs_get_native_pointer(np0), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np1)), (float)_sh_ljs_get_double(np2), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np3)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:234:3
static SHLegacyValue _34_call_28(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();

L0:
  ;
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetBorder(_sh_ljs_get_native_pointer(np0), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np1)), (float)_sh_ljs_get_double(np2));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:242:3
static SHLegacyValue _35_call_29(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np0 = _sh_ljs_param(frame, 2);
  np1 = _sh_ljs_double(0);
  if(_sh_ljs_get_bool(np0)) goto L1;
  goto L2;

L1:
  ;
  np1 = _sh_ljs_double(1);
  goto L2;
L2:
  ;
  // PhiInst
  np0 = _sh_ljs_param(frame, 1);
  NLSetHidden(_sh_ljs_get_native_pointer(np0), (bool)_sh_to_int32_double(_sh_ljs_get_double(np1)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:251:3
static SHLegacyValue _36_call_30(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();

L0:
  ;
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetMinWidth(_sh_ljs_get_native_pointer(np0), (float)_sh_ljs_get_double(np1), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np2)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:259:3
static SHLegacyValue _37_call_31(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();

L0:
  ;
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetMaxWidth(_sh_ljs_get_native_pointer(np0), (float)_sh_ljs_get_double(np1), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np2)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:267:3
static SHLegacyValue _38_call_32(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();

L0:
  ;
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetMinHeight(_sh_ljs_get_native_pointer(np0), (float)_sh_ljs_get_double(np1), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np2)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:275:3
static SHLegacyValue _39_call_33(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();
  SHLegacyValue np2 = _sh_ljs_undefined();

L0:
  ;
  np2 = _sh_ljs_param(frame, 3);
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  ffigen_nitroLayout_NLSetMaxHeight(_sh_ljs_get_native_pointer(np0), (float)_sh_ljs_get_double(np1), (int32_t)_sh_to_int32_double(_sh_ljs_get_double(np2)));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
// Generated/native.ts:283:3
static SHLegacyValue _40_call_34(SHRuntime *shr) {
  struct {
    SHLocals head;
  } locals;
  _sh_check_native_stack_overflow_inline(shr, &locals);
  SHLegacyValue *frame = _sh_enter(shr, &locals.head, 1);
  locals.head.count =0;
  SHUnit *shUnit = shr->units[unit_index];
  SHLegacyValue np0 = _sh_ljs_undefined();
  SHLegacyValue np1 = _sh_ljs_undefined();

L0:
  ;
  np1 = _sh_ljs_param(frame, 2);
  np0 = _sh_ljs_param(frame, 1);
  NLSetAspectRatio(_sh_ljs_get_native_pointer(np0), (float)_sh_ljs_get_double(np1));
  np0 = _sh_ljs_undefined();
  np0 = _sh_ljs_undefined();
  _sh_leave(shr, &locals.head, frame);
  return np0;
}
static unsigned char s_literal_val_buffer[128] = {128,35,240,31,0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0,2,0,0,0,3,0,0,0,0,0,0,0,1,0,0,0,2,0,0,0,0,0,0,0,1,0,0,0,2,0,0,0,3,0,0,0,4,0,0,0,5,0,0,0,0,0,0,0,1,0,0,0,2,0,0,0,3,0,0,0,4,0,0,0,5,0,0,0,0,0,0,0,1,0,0,0,2,0,0,0,0,0,0,0,1,0,0,0,2,0,0,0,0,0,0,0,1,0,0,0,2,0,0,0,3,0,0,0,};
static unsigned char s_obj_key_buffer[134] = {208,66,0,0,1,0,2,0,3,0,4,0,5,0,6,0,7,0,8,0,9,0,10,0,11,0,12,0,13,0,14,0,15,0,16,0,17,0,18,0,19,0,20,0,21,0,22,0,23,0,24,0,25,0,26,0,27,0,28,0,29,0,30,0,31,0,32,0,33,0,34,0,35,0,36,0,37,0,38,0,39,0,40,0,41,0,42,0,43,0,44,0,45,0,46,0,47,0,48,0,49,0,50,0,51,0,52,0,53,0,54,0,55,0,56,0,57,0,58,0,59,0,60,0,61,0,62,0,63,0,64,0,65,0,};
static const SHShapeTableEntry s_obj_shape_table[] = {
  { .key_buffer_offset = 0, .num_props = 0 },
  { .key_buffer_offset = 0, .num_props = 0 },
  { .key_buffer_offset = 0, .num_props = 66 },
  { .key_buffer_offset = 0, .num_props = 0 },
};
static unsigned char s_regexp_storage[0] = {};
static const SHRegExpTableEntry s_regexp_table[] = {
};

static const SHSrcLoc s_source_locations[] = {
  { .filename_idx = 66, .line = 0, .column = 0 },
};

static SHNativeFuncInfo s_function_info_table[] = {
  { .name_index = 72, .arg_count = 0, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 73, .arg_count = 0, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 73, .arg_count = 0, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 73, .arg_count = 0, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 74, .arg_count = 0, .prohibit_invoke = 0, .kind = 0 },
  { .name_index = 75, .arg_count = 0, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 76, .arg_count = 0, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 77, .arg_count = 1, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 78, .arg_count = 1, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 79, .arg_count = 1, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 80, .arg_count = 1, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 81, .arg_count = 1, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 82, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 83, .arg_count = 3, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 84, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 85, .arg_count = 3, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 86, .arg_count = 1, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 87, .arg_count = 3, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 88, .arg_count = 3, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 89, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 90, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 91, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 92, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 93, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 94, .arg_count = 3, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 95, .arg_count = 3, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 96, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 97, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 98, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 99, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 100, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 101, .arg_count = 4, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 102, .arg_count = 4, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 103, .arg_count = 4, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 104, .arg_count = 3, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 105, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 106, .arg_count = 3, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 107, .arg_count = 3, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 108, .arg_count = 3, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 109, .arg_count = 3, .prohibit_invoke = 2, .kind = 0 },
  { .name_index = 110, .arg_count = 2, .prohibit_invoke = 2, .kind = 0 },
};
static const char s_ascii_pool[] = {
  'N', 'L', 'N', 'u', 'l', 'l', 'N', 'o', 'd', 'e', '\0',
  'N', 'L', 'N', 'o', 'd', 'e', 'F', 'r', 'o', 'm', 'H', 'a', 'n', 'd', 'l', 'e', '\0',
  'N', 'L', 'P', 'a', 'r', 'e', 'n', 't', '\0',
  'N', 'L', 'F', 'i', 'r', 's', 't', 'C', 'h', 'i', 'l', 'd', '\0',
  'N', 'L', 'N', 'e', 'x', 't', 'S', 'i', 'b', 'l', 'i', 'n', 'g', '\0',
  'N', 'L', 'C', 'h', 'i', 'l', 'd', 'C', 'o', 'u', 'n', 't', '\0',
  'N', 'L', 'A', 'p', 'p', 'e', 'n', 'd', 'C', 'h', 'i', 'l', 'd', '\0',
  'N', 'L', 'I', 'n', 's', 'e', 'r', 't', 'B', 'e', 'f', 'o', 'r', 'e', '\0',
  'N', 'L', 'R', 'e', 'm', 'o', 'v', 'e', 'C', 'h', 'i', 'l', 'd', '\0',
  'N', 'L', 'S', 'o', 'l', 'v', 'e', '\0',
  'N', 'L', 'A', 'p', 'p', 'l', 'y', 'L', 'a', 'y', 'o', 'u', 't', '\0',
  'N', 'L', 'S', 'e', 't', 'W', 'i', 'd', 't', 'h', '\0',
  'N', 'L', 'S', 'e', 't', 'H', 'e', 'i', 'g', 'h', 't', '\0',
  'N', 'L', 'S', 'e', 't', 'F', 'l', 'e', 'x', 'G', 'r', 'o', 'w', '\0',
  'N', 'L', 'S', 'e', 't', 'F', 'l', 'e', 'x', 'S', 'h', 'r', 'i', 'n', 'k', '\0',
  'N', 'L', 'S', 'e', 't', 'F', 'l', 'e', 'x', 'B', 'a', 's', 'i', 's', '\0',
  'N', 'L', 'S', 'e', 't', 'F', 'l', 'e', 'x', 'D', 'i', 'r', 'e', 'c', 't', 'i', 'o', 'n', '\0',
  'N', 'L', 'S', 'e', 't', 'F', 'l', 'e', 'x', 'W', 'r', 'a', 'p', '\0',
  'N', 'L', 'S', 'e', 't', 'R', 'o', 'w', 'G', 'a', 'p', '\0',
  'N', 'L', 'S', 'e', 't', 'C', 'o', 'l', 'u', 'm', 'n', 'G', 'a', 'p', '\0',
  'N', 'L', 'S', 'e', 't', 'J', 'u', 's', 't', 'i', 'f', 'y', 'C', 'o', 'n', 't', 'e', 'n', 't', '\0',
  'N', 'L', 'S', 'e', 't', 'A', 'l', 'i', 'g', 'n', 'I', 't', 'e', 'm', 's', '\0',
  'N', 'L', 'S', 'e', 't', 'A', 'l', 'i', 'g', 'n', 'S', 'e', 'l', 'f', '\0',
  'N', 'L', 'S', 'e', 't', 'P', 'o', 's', 'i', 't', 'i', 'o', 'n', 'T', 'y', 'p', 'e', '\0',
  'N', 'L', 'S', 'e', 't', 'O', 'v', 'e', 'r', 'f', 'l', 'o', 'w', '\0',
  'N', 'L', 'S', 'e', 't', 'I', 'n', 's', 'e', 't', '\0',
  'N', 'L', 'S', 'e', 't', 'M', 'a', 'r', 'g', 'i', 'n', '\0',
  'N', 'L', 'S', 'e', 't', 'P', 'a', 'd', 'd', 'i', 'n', 'g', '\0',
  'N', 'L', 'S', 'e', 't', 'B', 'o', 'r', 'd', 'e', 'r', '\0',
  'N', 'L', 'S', 'e', 't', 'H', 'i', 'd', 'd', 'e', 'n', '\0',
  'N', 'L', 'S', 'e', 't', 'M', 'i', 'n', 'W', 'i', 'd', 't', 'h', '\0',
  'N', 'L', 'S', 'e', 't', 'M', 'a', 'x', 'W', 'i', 'd', 't', 'h', '\0',
  'N', 'L', 'S', 'e', 't', 'M', 'i', 'n', 'H', 'e', 'i', 'g', 'h', 't', '\0',
  'N', 'L', 'S', 'e', 't', 'M', 'a', 'x', 'H', 'e', 'i', 'g', 'h', 't', '\0',
  'N', 'L', 'S', 'e', 't', 'A', 's', 'p', 'e', 'c', 't', 'R', 'a', 't', 'i', 'o', '\0',
  'N', 'L', 'P', 'o', 'i', 'n', 't', '\0',
  'N', 'L', 'P', 'e', 'r', 'c', 'e', 'n', 't', '\0',
  'N', 'L', 'C', 'o', 'l', 'u', 'm', 'n', '\0',
  'N', 'L', 'R', 'o', 'w', '\0',
  'N', 'L', 'R', 'o', 'w', 'R', 'e', 'v', 'e', 'r', 's', 'e', '\0',
  'N', 'L', 'C', 'o', 'l', 'u', 'm', 'n', 'R', 'e', 'v', 'e', 'r', 's', 'e', '\0',
  'N', 'L', 'N', 'o', 'W', 'r', 'a', 'p', '\0',
  'N', 'L', 'W', 'r', 'a', 'p', '\0',
  'N', 'L', 'W', 'r', 'a', 'p', 'R', 'e', 'v', 'e', 'r', 's', 'e', '\0',
  'N', 'L', 'J', 'u', 's', 't', 'i', 'f', 'y', 'S', 't', 'a', 'r', 't', '\0',
  'N', 'L', 'J', 'u', 's', 't', 'i', 'f', 'y', 'C', 'e', 'n', 't', 'e', 'r', '\0',
  'N', 'L', 'J', 'u', 's', 't', 'i', 'f', 'y', 'E', 'n', 'd', '\0',
  'N', 'L', 'J', 'u', 's', 't', 'i', 'f', 'y', 'S', 'p', 'a', 'c', 'e', 'B', 'e', 't', 'w', 'e', 'e', 'n', '\0',
  'N', 'L', 'J', 'u', 's', 't', 'i', 'f', 'y', 'S', 'p', 'a', 'c', 'e', 'A', 'r', 'o', 'u', 'n', 'd', '\0',
  'N', 'L', 'J', 'u', 's', 't', 'i', 'f', 'y', 'S', 'p', 'a', 'c', 'e', 'E', 'v', 'e', 'n', 'l', 'y', '\0',
  'N', 'L', 'A', 'l', 'i', 'g', 'n', 'A', 'u', 't', 'o', '\0',
  'N', 'L', 'A', 'l', 'i', 'g', 'n', 'S', 't', 'r', 'e', 't', 'c', 'h', '\0',
  'N', 'L', 'A', 'l', 'i', 'g', 'n', 'S', 't', 'a', 'r', 't', '\0',
  'N', 'L', 'A', 'l', 'i', 'g', 'n', 'E', 'n', 'd', '\0',
  'N', 'L', 'A', 'l', 'i', 'g', 'n', 'C', 'e', 'n', 't', 'e', 'r', '\0',
  'N', 'L', 'A', 'l', 'i', 'g', 'n', 'B', 'a', 's', 'e', 'l', 'i', 'n', 'e', '\0',
  'N', 'L', 'A', 'b', 's', 'o', 'l', 'u', 't', 'e', '\0',
  'N', 'L', 'R', 'e', 'l', 'a', 't', 'i', 'v', 'e', '\0',
  'N', 'L', 'S', 't', 'a', 't', 'i', 'c', '\0',
  'N', 'L', 'O', 'v', 'e', 'r', 'f', 'l', 'o', 'w', 'V', 'i', 's', 'i', 'b', 'l', 'e', '\0',
  'N', 'L', 'O', 'v', 'e', 'r', 'f', 'l', 'o', 'w', 'H', 'i', 'd', 'd', 'e', 'n', '\0',
  'N', 'L', 'O', 'v', 'e', 'r', 'f', 'l', 'o', 'w', 'S', 'c', 'r', 'o', 'l', 'l', '\0',
  'N', 'L', 'L', 'e', 'f', 't', '\0',
  'N', 'L', 'R', 'i', 'g', 'h', 't', '\0',
  'N', 'L', 'T', 'o', 'p', '\0',
  'N', 'L', 'B', 'o', 't', 't', 'o', 'm', '\0',
  '\0',
  'p', 'r', 'o', 't', 'o', 't', 'y', 'p', 'e', '\0',
  'g', 'l', 'o', 'b', 'a', 'l', 'T', 'h', 'i', 's', '\0',
  'n', 'i', 't', 'r', 'o', 'L', 'a', 'y', 'o', 'u', 't', '\0',
  'T', 'y', 'p', 'e', 'E', 'r', 'r', 'o', 'r', '\0',
  'S', 'y', 'm', 'b', 'o', 'l', ' ', 'i', 's', ' ', 'n', 'o', 't', ' ', 'a', ' ', 'c', 'o', 'n', 's', 't', 'r', 'u', 'c', 't', 'o', 'r', '\0',
  'g', 'l', 'o', 'b', 'a', 'l', '\0',
  'A', 'r', 'r', 'a', 'y', '\0',
  'S', 'y', 'm', 'b', 'o', 'l', '\0',
  'O', 'b', 'j', 'e', 'c', 't', '\0',
  'c', 'a', 'l', 'l', '_', '0', '\0',
  'c', 'a', 'l', 'l', '_', '1', '\0',
  'c', 'a', 'l', 'l', '_', '2', '\0',
  'c', 'a', 'l', 'l', '_', '3', '\0',
  'c', 'a', 'l', 'l', '_', '4', '\0',
  'c', 'a', 'l', 'l', '_', '5', '\0',
  'c', 'a', 'l', 'l', '_', '6', '\0',
  'c', 'a', 'l', 'l', '_', '7', '\0',
  'c', 'a', 'l', 'l', '_', '8', '\0',
  'c', 'a', 'l', 'l', '_', '9', '\0',
  'c', 'a', 'l', 'l', '_', '1', '0', '\0',
  'c', 'a', 'l', 'l', '_', '1', '1', '\0',
  'c', 'a', 'l', 'l', '_', '1', '2', '\0',
  'c', 'a', 'l', 'l', '_', '1', '3', '\0',
  'c', 'a', 'l', 'l', '_', '1', '4', '\0',
  'c', 'a', 'l', 'l', '_', '1', '5', '\0',
  'c', 'a', 'l', 'l', '_', '1', '6', '\0',
  'c', 'a', 'l', 'l', '_', '1', '7', '\0',
  'c', 'a', 'l', 'l', '_', '1', '8', '\0',
  'c', 'a', 'l', 'l', '_', '1', '9', '\0',
  'c', 'a', 'l', 'l', '_', '2', '0', '\0',
  'c', 'a', 'l', 'l', '_', '2', '1', '\0',
  'c', 'a', 'l', 'l', '_', '2', '2', '\0',
  'c', 'a', 'l', 'l', '_', '2', '3', '\0',
  'c', 'a', 'l', 'l', '_', '2', '4', '\0',
  'c', 'a', 'l', 'l', '_', '2', '5', '\0',
  'c', 'a', 'l', 'l', '_', '2', '6', '\0',
  'c', 'a', 'l', 'l', '_', '2', '7', '\0',
  'c', 'a', 'l', 'l', '_', '2', '8', '\0',
  'c', 'a', 'l', 'l', '_', '2', '9', '\0',
  'c', 'a', 'l', 'l', '_', '3', '0', '\0',
  'c', 'a', 'l', 'l', '_', '3', '1', '\0',
  'c', 'a', 'l', 'l', '_', '3', '2', '\0',
  'c', 'a', 'l', 'l', '_', '3', '3', '\0',
  'c', 'a', 'l', 'l', '_', '3', '4', '\0',
};
static const char16_t s_u16_pool[] = {
};
static const uint32_t s_strings[] = {0,10,3741534069,11,16,604054566,28,8,3293988464,37,12,881065524,50,13,2780100951,64,12,1327728172,77,13,2560216267,91,14,907454479,106,13,1368469770,120,7,1504048618,128,13,4159069875,142,10,3501419834,153,11,3638609357,165,13,2942528650,179,15,1607314751,195,14,3025473233,210,18,3722130639,229,13,2361381677,243,11,4109888684,255,14,2052086168,270,19,2322454467,290,15,1346776526,306,14,1486810867,321,17,327553762,339,13,2740548672,353,10,1058760926,364,11,825941297,376,12,3320864122,389,11,2120026607,401,11,2586262424,413,13,3883483158,427,13,429876486,441,14,265516272,456,14,4155278980,471,16,434197159,488,7,1006378125,496,9,26554755,506,8,3927047412,515,5,1371542565,521,12,1176116574,534,15,1733085006,550,8,3400869917,559,6,2226203150,566,13,2074335493,580,14,1938528377,595,15,1209251755,611,12,3474503013,624,21,3515206663,646,20,3904035215,667,20,1406465162,688,11,1205590233,700,14,3293856124,715,12,415484824,728,10,937766115,739,13,567695388,753,15,1220964699,769,10,952491761,780,10,2930336679,791,8,4185995652,800,17,609779940,818,16,1291244048,835,16,1687760135,852,6,1460840458,859,7,586504604,867,5,3658425280,873,8,965822707,882,0,0,883,9,2155634493,893,10,4077459857,904,11,1638411300,916,9,2467505850,926,27,892550522,954,6,615793799,961,5,3111565995,967,6,4220271922,974,6,2518018554,981,6,3288097073,988,6,3288096192,995,6,3288095187,1002,6,3288094178,1009,6,3288093165,1016,6,3288092060,1023,6,3288091023,1030,6,3288090046,1037,6,3288089001,1044,6,3288087640,1051,7,3080834439,1059,7,3080843638,1067,7,3080844645,1075,7,3080845652,1083,7,3080846659,1091,7,3080839474,1099,7,3080840481,1107,7,3080841488,1115,7,3080842511,1123,7,3080818942,1131,7,3081893787,1139,7,3081894828,1147,7,3081895869,1155,7,3081888718,1163,7,3081889759,1171,7,3081890784,1179,7,3081891825,1187,7,3081834498,1195,7,3081835539,1203,7,3081836580,1211,7,3078737002,1219,7,3078746267,1227,7,3078747276,1235,7,3078748349,1243,7,3078749358,};
#define CREATE_THIS_UNIT sh_export_nitroLayout
struct UnitData {
  SHUnit unit;
  SHSymbolID symbol_data[111];
  SHWritePropertyCacheEntry write_prop_cache_data[6];
  SHReadPropertyCacheEntry read_prop_cache_data[3];
  SHPrivateNameCacheEntry private_name_cache_data[0];
  SHCompressedPointer object_literal_class_cache[4];
};
SHUnit *CREATE_THIS_UNIT(void) {
  struct UnitData *unit_data = calloc(sizeof(struct UnitData), 1);
  *unit_data = (struct UnitData){.unit = {.index = &unit_index,.num_symbols =111, .num_write_prop_cache_entries = 6, .num_read_prop_cache_entries = 3, .ascii_pool = s_ascii_pool, .u16_pool = s_u16_pool,.strings = s_strings, .symbols = unit_data->symbol_data,.write_prop_cache = unit_data->write_prop_cache_data,.read_prop_cache = unit_data->read_prop_cache_data, .private_name_cache = unit_data->private_name_cache_data, .obj_key_buffer = s_obj_key_buffer, .obj_key_buffer_size = 134, .literal_val_buffer = s_literal_val_buffer, .literal_val_buffer_size = 128, .obj_shape_table = s_obj_shape_table, .obj_shape_table_count = 4, .object_literal_class_cache = unit_data->object_literal_class_cache, .regexp_storage = s_regexp_storage, .regexp_table = s_regexp_table, .num_regexps = 0, .source_locations = s_source_locations, .source_locations_size = 1, .unit_main = _0_global, .unit_main_info = &s_function_info_table[0], .unit_name = "sh_compiled" }};
  return (SHUnit *)unit_data;
}

SHSymbolID *get_symbols(SHUnit *unit) {
  return ((struct UnitData *)unit)->symbol_data;
}

SHWritePropertyCacheEntry *get_write_prop_cache(SHUnit *unit) {
  return ((struct UnitData *)unit)->write_prop_cache_data;
}
SHReadPropertyCacheEntry *get_read_prop_cache(SHUnit *unit) {
  return ((struct UnitData *)unit)->read_prop_cache_data;
}
SHPrivateNameCacheEntry *get_private_name_cache(SHUnit *unit) {
  return ((struct UnitData *)unit)->private_name_cache_data;
}
