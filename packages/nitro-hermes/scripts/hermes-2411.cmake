# Patch only the host compiler's copy. SwiftPM and Android share the clean submodule.
function(patch_literal_buffer_builder)
  set(file LiteralBufferBuilder.cpp)
  set(patch hermes-2411.patch)
  # Git expects LF in the patch even on Windows checkouts with autocrlf.
  configure_file("${CMAKE_CURRENT_FUNCTION_LIST_DIR}/${patch}" "${patch}" @ONLY NEWLINE_STYLE UNIX)
  configure_file("lib/BCGen/${file}" "${file}" COPYONLY)
  # Git otherwise skips paths outside the checkout-relative build directory.
  execute_process(
    COMMAND git --work-tree=. apply -p3 "${patch}"
    WORKING_DIRECTORY "${CMAKE_BINARY_DIR}"
    COMMAND_ERROR_IS_FATAL ANY
  )

  get_target_property(sources hermesBackend_obj SOURCES)
  if(NOT file IN_LIST sources)
    message(FATAL_ERROR "Expected ${file} in hermesBackend_obj")
  endif()
  list(REMOVE_ITEM sources "${file}")
  set_property(TARGET hermesBackend_obj PROPERTY SOURCES ${sources} "${CMAKE_BINARY_DIR}/${file}")
endfunction()

cmake_language(DEFER CALL patch_literal_buffer_builder)
