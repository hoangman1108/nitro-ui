# Use the same prefixed OpenSSL symbols and headers as QuickCrypto.
target_include_directories(NitroOTA PRIVATE
  "${CMAKE_CURRENT_LIST_DIR}/../cpp/include"
  "${CMAKE_CURRENT_BINARY_DIR}/quickcrypto-openssl/include"
  $<TARGET_PROPERTY:opensslstatic::crypto,INTERFACE_INCLUDE_DIRECTORIES>
)
target_compile_options(NitroOTA PRIVATE -include quickcrypto_openssl_prefix.h)
target_link_libraries(NitroOTA NitroBundleStorage QuickCrypto z android)
